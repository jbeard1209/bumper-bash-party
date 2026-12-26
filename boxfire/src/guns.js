// Realistic-looking guns, built from simple shapes at real-world size (metres).
// Each gun points down -Z with the trigger near the origin. userData tells the
// hands and the aim-down-sights code where things are:
//   grip  - right hand position     fore - left hand position
//   sight - point you look through  eye  - how far the eye sits behind the sight
//   muzzleZ - end of the barrel
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let M = null;
function mats() {
  if (M) return M;
  M = {
    steel: new THREE.MeshStandardMaterial({ color: '#25272b', metalness: 0.85, roughness: 0.36 }),
    black: new THREE.MeshStandardMaterial({ color: '#1a1b1d', metalness: 0.2, roughness: 0.55 }),
    poly: new THREE.MeshStandardMaterial({ color: '#2b2d2f', metalness: 0.0, roughness: 0.68 }),
    tan: new THREE.MeshStandardMaterial({ color: '#7c6c50', metalness: 0.0, roughness: 0.7 }),
    olive: new THREE.MeshStandardMaterial({ color: '#4a4f3a', metalness: 0.0, roughness: 0.72 }),
    wood: new THREE.MeshStandardMaterial({ color: '#3e2716', metalness: 0.0, roughness: 0.55 }),
    brass: new THREE.MeshStandardMaterial({ color: '#b08a4a', metalness: 0.9, roughness: 0.35 }),
    lens: new THREE.MeshStandardMaterial({ color: '#0a1220', metalness: 1.0, roughness: 0.05, envMapIntensity: 2.2 }),
    dot: makeSightGlass('dot'),
    holo: makeSightGlass('holo'),
    white: new THREE.MeshStandardMaterial({ color: '#d8d8d0', metalness: 0.2, roughness: 0.5 }),
  };
  for (const m of Object.values(M)) m.userData.shared = true;
  return M;
}
// The first-person gun gets its own copies of the materials. It's drawn in a separate scene (own
// lights, no fog), and a material used in both scenes makes three.js re-derive its shader setup
// twice every frame (a steady stream of garbage and CPU time we measured as the top allocator).
let MFP = null;
function fpMats() {
  if (MFP) return MFP;
  const base = mats(); MFP = {};
  for (const [k, m] of Object.entries(base)) { MFP[k] = m.clone(); MFP[k].userData.shared = true; }
  return MFP;
}

function makeSightGlass(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(120,160,190,0.10)'; g.fillRect(0, 0, 128, 128);
  // green, not red: red now means an enemy (their whole body glows red), so your own sight must not be
  g.shadowColor = '#12e84a'; g.shadowBlur = 8;
  g.fillStyle = '#4dff7a';
  if (kind === 'holo') {
    g.strokeStyle = '#4dff7a'; g.lineWidth = 3;
    g.beginPath(); g.arc(64, 64, 34, 0, Math.PI * 2); g.stroke();
  }
  g.beginPath(); g.arc(64, 64, kind === 'holo' ? 4 : 5, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
}

// ------------------------------------------------------------------ shape helpers
function dsMat(m, k) {
  const key = k + 'DS';
  if (!m[key]) { m[key] = m[k].clone(); m[key].side = THREE.DoubleSide; m[key].userData.shared = true; }
  return m[key];
}
function rbox(g, m, w, h, d, x, y, z, r = 0.006) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m);
  mesh.position.set(x, y, z); g.add(mesh); return mesh;
}
// cylinder lying along Z, from z0 to z1
function tube(g, m, r0, r1, z0, z1, y = 0, x = 0, seg = 18, open = false) {
  const len = Math.abs(z1 - z0);
  const geo = new THREE.CylinderGeometry(r1, r0, len, seg, 1, open);
  geo.rotateX(-Math.PI / 2); // +Y -> -Z: r0 at the z0 end (toward +Z)
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, (z0 + z1) / 2); g.add(mesh); return mesh;
}
// side profile: points are [forward, up] pairs (forward = toward the muzzle), extruded to `width`
function profile(g, m, pts, width, x = 0, bevel = 0.004) {
  const s = new THREE.Shape();
  pts.forEach(([f, y], i) => (i ? s.lineTo(f, y) : s.moveTo(f, y)));
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(Math.PI / 2); // shape x (forward) -> -Z, extrusion -> X
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.x = x; g.add(mesh); return mesh;
}
function rail(g, m, z0, z1, y) {
  rbox(g, m, 0.022, 0.008, Math.abs(z1 - z0), 0, y, (z0 + z1) / 2, 0.002);
  for (let z = z1 + 0.008; z < z0; z += 0.016) rbox(g, m, 0.024, 0.006, 0.006, 0, y + 0.006, z, 0.001);
}
function glass(g, m, r, z, y) {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(r, 24), m);
  mesh.position.set(0, y, z); mesh.renderOrder = 5; g.add(mesh); return mesh;
}
// The sight sits on a tall riser and its ring is thin and wide (Dec 21): on a phone the old thick tube and
// the gun body under it covered the very enemy you were aiming at.
function redDot(g, m, y, z, holo = false) {
  if (holo) {
    rbox(g, m.black, 0.03, 0.036, 0.05, 0, y - 0.044, z);
    rbox(g, m.black, 0.004, 0.056, 0.03, -0.026, y, z); rbox(g, m.black, 0.004, 0.056, 0.03, 0.026, y, z);
    rbox(g, m.black, 0.056, 0.004, 0.03, 0, y + 0.028, z); rbox(g, m.black, 0.056, 0.004, 0.03, 0, y - 0.028, z);
    glass(g, m.holo, 0.024, z - 0.01, y).scale.set(1.05, 1, 1);
  } else {
    rbox(g, m.black, 0.022, 0.04, 0.04, 0, y - 0.048, z);
    tube(g, m.black, 0.028, 0.028, z + 0.004, z - 0.012, y, 0, 24, true).material = dsMat(m, 'black');
    tube(g, m.steel, 0.0295, 0.0295, z - 0.008, z - 0.014, y, 0, 24, true).material = dsMat(m, 'steel');
    glass(g, m.dot, 0.027, z - 0.008, y);
  }
}

// Handguns get a small reflex sight on the slide (Dec 26: the owner asked for real sights on the pistol;
// before, aiming a handgun only zoomed a bare slide). Same thin ring and green dot as the rifle's, smaller.
function miniDot(g, m, y, z) {
  rbox(g, m.black, 0.02, 0.012, 0.034, 0, y - 0.027, z, 0.003);
  tube(g, m.black, 0.0205, 0.0205, z + 0.003, z - 0.009, y, 0, 20, true).material = dsMat(m, 'black');
  glass(g, m.dot, 0.0195, z - 0.006, y);
}

// parts behind the grip: hidden in first person, where they'd only fill the corner of the screen
function stock(mesh) { mesh.userData.stock = true; return mesh; }
// the magazine: drawn as its own piece in first person so the reload can drop and seat it
function magp(mesh) { mesh.userData.mag = true; return mesh; }

// ------------------------------------------------------------------ the guns
const BUILD = {
  rifle(g, m) {
    rbox(g, m.black, 0.058, 0.07, 0.3, 0, 0.035, -0.06);
    rbox(g, m.black, 0.052, 0.05, 0.19, 0, -0.018, -0.03);
    rbox(g, m.poly, 0.066, 0.066, 0.31, 0, 0.032, -0.37, 0.012);
    for (let z = -0.25; z > -0.5; z -= 0.045) rbox(g, m.black, 0.068, 0.012, 0.018, 0, 0.032, z, 0.003); // vent slots
    rail(g, m.black, 0.09, -0.52, 0.072);
    tube(g, m.steel, 0.011, 0.011, -0.52, -0.66, 0.035);
    tube(g, m.steel, 0.016, 0.016, -0.66, -0.73, 0.035, 0, 8);
    rbox(g, m.black, 0.012, 0.012, 0.02, 0, 0.065, -0.5); // front sight post base
    magp(profile(g, m.poly, [[-0.06, -0.035], [-0.13, -0.04], [-0.155, -0.22], [-0.085, -0.235]].map(([f, y]) => [-f, y]), 0.026));
    profile(g, m.poly, [[-0.015, -0.035], [0.025, -0.035], [0.065, -0.15], [0.025, -0.152]].map(([f, y]) => [-f, y]), 0.03);
    rbox(g, m.black, 0.008, 0.006, 0.07, 0, -0.05, -0.05, 0.002); // trigger guard
    stock(tube(g, m.black, 0.016, 0.016, 0.07, 0.24, 0.03));
    stock(profile(g, m.poly, [[0.12, 0.055], [0.3, 0.05], [0.33, -0.075], [0.28, -0.08], [0.2, -0.005], [0.12, 0.005]].map(([f, y]) => [-f, y]), 0.044));
    rbox(g, m.black, 0.014, 0.012, 0.03, 0.03, 0.05, 0.05, 0.003); // charging handle
    redDot(g, m, 0.142, -0.04);
    return { grip: [0, -0.075, 0.04], fore: [0, -0.012, -0.33], sight: [0, 0.142, -0.048], rise: 0.03, eye: 0.19, muzzleZ: -0.74 };
  },
  smg(g, m) {
    rbox(g, m.black, 0.052, 0.075, 0.26, 0, 0.02, -0.07);
    rbox(g, m.poly, 0.056, 0.055, 0.12, 0, 0.012, -0.24, 0.01);
    tube(g, m.black, 0.019, 0.019, -0.29, -0.43, 0.025);
    tube(g, m.steel, 0.02, 0.02, -0.425, -0.435, 0.025, 0, 18);
    magp(profile(g, m.black, [[0.06, -0.015], [0.1, -0.015], [0.105, -0.2], [0.07, -0.2]].map(([f, y]) => [f, y]), 0.026)); // straight mag (forward)
    profile(g, m.poly, [[-0.01, -0.015], [-0.05, -0.015], [-0.075, -0.13], [-0.035, -0.135]], 0.03);
    rbox(g, m.black, 0.008, 0.006, 0.06, 0, -0.035, -0.02, 0.002);
    rail(g, m.black, 0.05, -0.2, 0.06);
    stock(rbox(g, m.steel, 0.008, 0.008, 0.2, -0.02, 0.03, 0.16, 0.002)); stock(rbox(g, m.steel, 0.008, 0.008, 0.2, 0.02, 0.03, 0.16, 0.002));
    stock(rbox(g, m.black, 0.05, 0.1, 0.02, 0, -0.005, 0.26, 0.005));
    redDot(g, m, 0.124, -0.06, true);
    return { grip: [0, -0.07, 0.045], fore: [0, -0.04, -0.2], sight: [0, 0.124, -0.07], rise: 0.026, eye: 0.2, muzzleZ: -0.44 };
  },
  scatter(g, m) {
    rbox(g, m.black, 0.058, 0.085, 0.24, 0, 0.02, -0.05);
    tube(g, m.steel, 0.015, 0.014, -0.17, -0.74, 0.042);
    tube(g, m.black, 0.013, 0.013, -0.17, -0.64, 0.008);
    tube(g, m.steel, 0.014, 0.014, -0.64, -0.66, 0.008);
    rbox(g, m.wood, 0.056, 0.048, 0.19, 0, 0.0, -0.38, 0.014); // pump
    for (let z = -0.31; z > -0.46; z -= 0.025) rbox(g, m.black, 0.058, 0.005, 0.008, 0, 0.0, z, 0.002);
    profile(g, m.wood, [[0.07, 0.04], [0.37, 0.022], [0.385, -0.1], [0.34, -0.105], [0.11, -0.035], [0.075, -0.11], [0.035, -0.105], [0.04, -0.02], [0.07, -0.02]].map(([f, y]) => [-f, y]), 0.045);
    rbox(g, m.black, 0.008, 0.006, 0.06, 0, -0.03, -0.01, 0.002);
    rbox(g, m.steel, 0.006, 0.012, 0.006, 0, 0.063, -0.735, 0.002); // bead
    tube(g, m.black, 0.011, 0.011, 0.012, 0.0, 0.075, 0, 16, true).material = dsMat(m, 'black'); // ghost ring
    rbox(g, m.black, 0.006, 0.02, 0.01, 0, 0.06, 0.006, 0.002);
    return { grip: [0, -0.06, 0.06], fore: [0, -0.03, -0.39], sight: [0, 0.07, 0.0], eye: 0.22, muzzleZ: -0.75 };
  },
  rail(g, m) {
    rbox(g, m.black, 0.06, 0.07, 0.3, 0, 0.032, -0.05);
    rbox(g, m.olive, 0.064, 0.06, 0.36, 0, 0.02, -0.38, 0.012);
    tube(g, m.steel, 0.017, 0.012, -0.2, -0.92, 0.04);
    tube(g, m.steel, 0.02, 0.02, -0.9, -0.97, 0.04, 0, 8);
    stock(profile(g, m.olive, [[0.1, 0.055], [0.42, 0.05], [0.44, -0.09], [0.39, -0.1], [0.3, -0.03], [0.16, -0.03], [0.12, -0.0]].map(([f, y]) => [-f, y]), 0.046));
    stock(rbox(g, m.olive, 0.05, 0.022, 0.12, 0, 0.078, 0.25, 0.008)); // cheek riser
    profile(g, m.poly, [[-0.005, -0.01], [0.035, -0.01], [0.075, -0.14], [0.035, -0.142]].map(([f, y]) => [-f, y]), 0.032);
    magp(rbox(g, m.black, 0.05, 0.06, 0.07, 0, -0.03, -0.12));
    rbox(g, m.black, 0.008, 0.006, 0.06, 0, -0.03, -0.03, 0.002);
    rbox(g, m.steel, 0.012, 0.01, 0.04, 0.035, 0.055, 0.03, 0.003); // bolt handle
    tube(g, m.steel, 0.008, 0.008, 0.02, 0.03, 0.055, 0.055);
    rail(g, m.black, 0.1, -0.25, 0.068);
    // the big scope
    rbox(g, m.black, 0.02, 0.035, 0.02, 0, 0.085, -0.16, 0.004); rbox(g, m.black, 0.02, 0.035, 0.02, 0, 0.085, 0.02, 0.004);
    tube(g, m.black, 0.018, 0.018, 0.06, -0.2, 0.11);
    tube(g, m.black, 0.019, 0.029, -0.19, -0.28, 0.11);
    tube(g, m.black, 0.029, 0.029, -0.28, -0.3, 0.11);
    tube(g, m.black, 0.022, 0.02, 0.12, 0.05, 0.11);
    tube(g, m.steel, 0.022, 0.022, 0.12, 0.125, 0.11, 0, 18, true);
    glass(g, m.lens, 0.026, -0.301, 0.11).rotation.y = Math.PI;
    const t1 = tube(g, m.black, 0.012, 0.012, -0.05, -0.08, 0.11); t1.rotation.x = 0; t1.position.set(0, 0.135, -0.065); t1.rotation.set(Math.PI / 2, 0, 0);
    const t2 = tube(g, m.black, 0.012, 0.012, -0.05, -0.08, 0.11); t2.position.set(0.025, 0.11, -0.065); t2.rotation.set(0, Math.PI / 2, 0);
    // folded bipod
    tube(g, m.black, 0.005, 0.005, -0.56, -0.82, -0.005, 0.012, 8); tube(g, m.black, 0.005, 0.005, -0.56, -0.82, -0.005, -0.012, 8);
    return { grip: [0, -0.07, 0.05], fore: [0, -0.02, -0.33], sight: [0, 0.11, 0.13], eye: 0.08, muzzleZ: -0.98, scope: true };
  },
  cannon(g, m) {
    rbox(g, m.steel, 0.034, 0.07, 0.12, 0, 0.01, -0.03);
    tube(g, m.steel, 0.023, 0.023, 0.0, -0.05, 0.012, 0, 6);
    rbox(g, m.steel, 0.028, 0.042, 0.18, 0, 0.022, -0.17, 0.008);
    rbox(g, m.steel, 0.008, 0.008, 0.16, 0, 0.045, -0.17, 0.003); // top rib
    rbox(g, m.steel, 0.004, 0.012, 0.01, 0, 0.053, -0.25, 0.002); // front blade
    rbox(g, m.steel, 0.006, 0.008, 0.01, -0.006, 0.05, 0.018, 0.002); rbox(g, m.steel, 0.006, 0.008, 0.01, 0.006, 0.05, 0.018, 0.002);
    rbox(g, m.steel, 0.01, 0.022, 0.014, 0, 0.045, 0.035, 0.003); // hammer
    profile(g, m.wood, [[0.035, -0.015], [-0.03, -0.015], [-0.06, -0.135], [-0.005, -0.14]].map(([f, y]) => [f, y]), 0.036);
    rbox(g, m.steel, 0.006, 0.005, 0.05, 0, -0.03, -0.005, 0.002);
    miniDot(g, m, 0.079, -0.02);
    return { grip: [0, -0.07, 0.02], fore: [0.0, -0.085, 0.03], sight: [0, 0.079, -0.026], rise: 0.018, eye: 0.26, muzzleZ: -0.27, pistol: true };
  },
  pistol(g, m) {
    rbox(g, m.black, 0.03, 0.034, 0.19, 0, 0.026, -0.075, 0.005);
    for (let z = 0.0; z > -0.04; z -= 0.008) rbox(g, m.black, 0.032, 0.026, 0.003, 0, 0.026, z, 0.001); // serrations
    rbox(g, m.poly, 0.028, 0.022, 0.16, 0, 0.0, -0.065, 0.004);
    profile(g, m.poly, [[0.02, -0.008], [-0.035, -0.008], [-0.058, -0.12], [-0.008, -0.124]].map(([f, y]) => [f, y]), 0.03);
    rbox(g, m.steel, 0.004, 0.008, 0.006, 0, 0.047, -0.16, 0.001);
    rbox(g, m.steel, 0.018, 0.008, 0.008, 0, 0.047, 0.008, 0.002);
    rbox(g, m.poly, 0.006, 0.005, 0.045, 0, -0.025, -0.04, 0.002);
    miniDot(g, m, 0.07, -0.015);
    return { grip: [0, -0.06, 0.012], fore: [0.0, -0.075, 0.025], sight: [0, 0.07, -0.021], rise: 0.016, eye: 0.27, muzzleZ: -0.175, pistol: true };
  },
  // Hornet machine pistol: the pistol's shape with a long straight magazine and a stubby compensator
  burst(g, m) {
    rbox(g, m.black, 0.032, 0.036, 0.2, 0, 0.026, -0.08, 0.005);
    rbox(g, m.poly, 0.03, 0.024, 0.17, 0, 0.0, -0.07, 0.004);
    rbox(g, m.steel, 0.036, 0.04, 0.035, 0, 0.026, -0.195, 0.004); // compensator
    for (let z = -0.182; z > -0.21; z -= 0.01) rbox(g, m.black, 0.038, 0.006, 0.004, 0, 0.04, z, 0.001);
    profile(g, m.poly, [[0.02, -0.008], [-0.035, -0.008], [-0.058, -0.12], [-0.008, -0.124]].map(([f, y]) => [f, y]), 0.03);
    magp(rbox(g, m.black, 0.022, 0.13, 0.032, 0, -0.17, 0.03, 0.003)); // long stick magazine below the grip
    rbox(g, m.poly, 0.006, 0.005, 0.045, 0, -0.025, -0.04, 0.002);
    miniDot(g, m, 0.072, -0.015);
    return { grip: [0, -0.06, 0.012], fore: [0.0, -0.075, 0.025], sight: [0, 0.072, -0.021], rise: 0.016, eye: 0.27, muzzleZ: -0.215, pistol: true };
  },
  // Stubby sawn-off: two short fat barrels side by side on a wooden pistol grip
  stub(g, m) {
    rbox(g, m.steel, 0.07, 0.05, 0.09, 0, 0.02, -0.02, 0.006); // receiver
    tube(g, m.black, 0.019, 0.019, -0.06, -0.27, 0.028, 0.019, 14); tube(g, m.black, 0.019, 0.019, -0.06, -0.27, 0.028, -0.019, 14);
    rbox(g, m.black, 0.012, 0.01, 0.2, 0, 0.05, -0.16, 0.002); // top rib
    rbox(g, m.steel, 0.006, 0.01, 0.008, 0, 0.06, -0.26, 0.002); // bead
    rbox(g, m.wood, 0.052, 0.03, 0.19, 0, -0.008, -0.165, 0.008); // fore-end
    profile(g, m.wood, [[0.04, -0.005], [-0.03, -0.005], [-0.065, -0.135], [-0.005, -0.14]].map(([f, y]) => [f, y]), 0.04);
    rbox(g, m.steel, 0.006, 0.005, 0.05, 0, -0.03, -0.005, 0.002);
    return { grip: [0, -0.07, 0.02], fore: [0.0, -0.085, 0.03], sight: [0, 0.066, 0.02], eye: 0.3, muzzleZ: -0.28, pistol: true };
  },
};

// Guns are built once per kind and merged into one mesh per material, so a gun costs a handful
// of draw calls instead of dozens (that mattered: ten players' guns were ~400 draw calls a frame).
const PROTO = new Map();
// merge every mesh of a group into one mesh per material (sight glass stays separate)
function mergeGroup(g, skip = () => false) {
  g.updateMatrixWorld(true);
  const groups = new Map();
  const keep = [];
  g.traverse((o) => {
    if (!o.isMesh || skip(o)) return;
    if (o.renderOrder) { keep.push(o); return; }
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(o.matrixWorld);
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(geo);
  });
  const out = new THREE.Group();
  for (const [mat, list] of groups) {
    const merged = mergeGeometries(list, false);
    list.forEach((x) => x.dispose());
    merged.userData.shared = true;
    out.add(new THREE.Mesh(merged, mat));
  }
  for (const o of keep) { o.geometry.userData.shared = true; o.removeFromParent(); out.add(o); }
  return out;
}
function buildMerged(key, fp) {
  const g = new THREE.Group();
  const info = (BUILD[key] || BUILD.rifle)(g, fp ? fpMats() : mats());
  const out = mergeGroup(g, (o) => fp && (o.userData.stock || o.userData.mag));
  Object.assign(out.userData, info, { key });
  if (fp) {
    const mags = []; g.traverse((o) => { if (o.isMesh && o.userData.mag) mags.push(o); });
    if (mags.length) {
      const mg = new THREE.Group(); for (const o of mags) mg.add(o); // g sits at the origin, so local = world
      const merged = mergeGroup(mg);
      const box = new THREE.Box3().setFromObject(merged);
      out.userData.magC = box.getCenter(new THREE.Vector3()).toArray();
      merged.name = 'mag'; out.add(merged);
    }
    const { right, left } = makeFPArms(out);
    out.add(right); left.name = 'leftArm'; out.add(left);
  }
  return out;
}

export function makeGun(key, { shadows = true, fp = false } = {}) {
  const id = key + (fp ? ':fp' : '');
  if (!PROTO.has(id)) PROTO.set(id, buildMerged(key, fp));
  const proto = PROTO.get(id);
  const g = proto.clone(); // shares geometry and materials
  g.userData = { ...proto.userData };
  g.traverse((o) => { if (o.isMesh) { o.castShadow = shadows; o.receiveShadow = false; } });
  return g;
}

// First-person hands and sleeves for a gun (gloved, simple shapes, kept dark so they read as hands
// without stealing attention). Sleeves run off the bottom of the screen.
const _u = new THREE.Vector3(), _v = new THREE.Vector3();
function limb(g, m, a, b, r0, r1) {
  _u.set(...b).sub(_v.set(...a));
  const len = _u.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, 14, 1);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _u.normalize());
  g.add(mesh); return mesh;
}
let AM = null;
export function makeFPArms(gun) {
  if (!AM) AM = {
    glove: new THREE.MeshStandardMaterial({ color: '#232427', roughness: 0.78, metalness: 0.05 }),
    sleeve: new THREE.MeshStandardMaterial({ color: '#34362c', roughness: 0.92 }),
    cuff: new THREE.MeshStandardMaterial({ color: '#2f3129', roughness: 0.85 }),
  };
  if (!AM.glove.userData.shared) for (const m of Object.values(AM)) m.userData.shared = true;
  const u = gun.userData;
  const g = new THREE.Group();
  const [gx, gy, gz] = u.grip;
  // right hand wrapped around the pistol grip, index finger along the frame
  const rh = new THREE.Group(); rh.position.set(gx + 0.004, gy + 0.01, gz + 0.01); rh.rotation.x = -0.25; g.add(rh);
  rbox(rh, AM.glove, 0.05, 0.085, 0.075, 0.006, 0.0, 0.015, 0.02);
  rbox(rh, AM.glove, 0.052, 0.07, 0.03, 0.0, -0.01, -0.035, 0.012);
  rbox(rh, AM.glove, 0.018, 0.018, 0.07, 0.024, 0.045, -0.03, 0.008); // trigger finger
  rbox(rh, AM.glove, 0.02, 0.02, 0.06, -0.026, 0.04, -0.01, 0.009); // thumb
  const rw = [gx + 0.012, gy - 0.02, gz + 0.07];
  limb(g, AM.cuff, rw, [gx + 0.03, gy - 0.06, gz + 0.16], 0.036, 0.042);
  limb(g, AM.sleeve, [gx + 0.03, gy - 0.06, gz + 0.16], [gx + 0.16, gy - 0.32, gz + 0.5], 0.044, 0.06);
  // left hand under the front of the gun
  const [fx, fy, fz] = u.fore;
  const lg = new THREE.Group(); // the left arm is its own piece so it can leave the gun to reload
  const lh = new THREE.Group(); lg.add(lh);
  if (u.pistol) {
    lh.position.set(fx - 0.03, fy + 0.01, fz - 0.005); lh.rotation.z = 0.5;
    rbox(lh, AM.glove, 0.05, 0.08, 0.07, 0, 0, 0, 0.02);
    limb(lg, AM.cuff, [fx - 0.05, fy - 0.03, fz + 0.04], [fx - 0.08, fy - 0.07, fz + 0.12], 0.035, 0.042);
    limb(lg, AM.sleeve, [fx - 0.08, fy - 0.07, fz + 0.12], [fx - 0.26, fy - 0.3, fz + 0.45], 0.044, 0.06);
  } else {
    lh.position.set(fx - 0.008, fy - 0.018, fz); lh.rotation.z = 0.35;
    rbox(lh, AM.glove, 0.06, 0.03, 0.095, 0, 0, 0, 0.012);
    rbox(lh, AM.glove, 0.016, 0.05, 0.08, 0.034, 0.02, -0.005, 0.007); // fingers up the right side
    rbox(lh, AM.glove, 0.018, 0.04, 0.05, -0.032, 0.022, 0.01, 0.008); // thumb
    limb(lg, AM.cuff, [fx - 0.03, fy - 0.035, fz + 0.04], [fx - 0.06, fy - 0.06, fz + 0.13], 0.035, 0.042);
    limb(lg, AM.sleeve, [fx - 0.06, fy - 0.06, fz + 0.13], [fx - 0.3, fy - 0.3, fz + 0.5], 0.044, 0.062);
  }
  return { right: mergeGroup(g), left: mergeGroup(lg) };
}
