// Builds the 3D stadium for an arena: pitch, curved walls, goals with nets, glowing trims,
// boost pads, stands full of fans, floodlights and big score screens.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TEAM_COLORS = [new THREE.Color(0x2f8cff), new THREE.Color(0xff8a1f)];
export const TEAM_HEX = ['#2f8cff', '#ff8a1f'];

export const THEMES = {
  sunset: { hdri: 'sunset', exposure: 0.95, sun: 0xffc48a, sunI: 2.6, sunDir: [-40, 38, -60], hemi: [0xffe0c0, 0x3a2a40, 0.5], fog: 0xe8a77a, fogNear: 170, fogFar: 520, floor: 'turf', turf: ['#3f9a3a', '#4aa842'], wall: 0x1b2440, envI: 0.9, bg: 'sky', sky: { top: 0x1d3f8f, mid: 0x6c7fc4, hor: 0xffa060, sunCol: 0xffc070, clouds: 0.55, cloudCol: 0xffb38a }, bloom: 0.45 },
  neon: { hdri: 'night', exposure: 1.0, sun: 0x9fb4ff, sunI: 1.1, sunDir: [30, 60, 20], hemi: [0x6a6aff, 0x120a24, 0.55], fog: 0x0b0820, fogNear: 160, fogFar: 480, floor: 'neon', wall: 0x0c0c24, envI: 0.7, bg: 'night', bloom: 0.85 },
  frost: { hdri: 'dawn', exposure: 0.82, sun: 0xdfefff, sunI: 1.7, sunDir: [50, 70, 30], hemi: [0xe8f4ff, 0x4a6080, 0.45], fog: 0xa9c4e0, fogNear: 160, fogFar: 500, floor: 'ice', wall: 0x22385a, envI: 0.6, bg: 'sky', sky: { top: 0x3a6fb8, mid: 0x9cc4ea, hor: 0xf3d6e4, sunCol: 0xfff0e0, clouds: 0.35, cloudCol: 0xffffff }, bloom: 0.4 },
  park: { hdri: 'park', exposure: 1.0, sun: 0xfff3dc, sunI: 3.0, sunDir: [40, 80, 30], hemi: [0xdff0ff, 0x4a6a30, 0.55], fog: 0xbfdcf2, fogNear: 160, fogFar: 500, floor: 'turf', turf: ['#4caf3e', '#5bbd4a'], wall: 0x22314a, envI: 1.0, bg: 'sky', sky: { top: 0x2a6fd6, mid: 0x6fa8ec, hor: 0xd2e8fb, sunCol: 0xfffbe8, clouds: 0.6, cloudCol: 0xffffff }, bloom: 0.35 },
  dawn: { hdri: 'dawn', exposure: 0.95, sun: 0xffd8b0, sunI: 2.4, sunDir: [-60, 45, 40], hemi: [0xd8e0ff, 0x3a3050, 0.55], fog: 0xb6b8d8, fogNear: 200, fogFar: 600, floor: 'turf', turf: ['#3b8f43', '#46a04d'], wall: 0x1e2444, envI: 0.9, bg: 'sky', sky: { top: 0x2a2a6a, mid: 0x7a6fb0, hor: 0xffc79a, sunCol: 0xffe2c0, clouds: 0.5, cloudCol: 0xffd2b8 }, bloom: 0.45 },
};

const rnd = (a, b) => a + Math.random() * (b - a);
const _wht = new THREE.Color(0xffffff);
const _tg = new THREE.Vector3(), _dir = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);

// ------------------------------------------------------------------ textures
function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); }
  return t;
}

function pitchTexture(A, theme, linesOnly = false) {
  const fw = 2 * (A.hx - A.r), fz = 2 * (A.hz - A.r);
  const W = 2048, H = Math.min(4096, Math.round((W * fz) / fw));
  const sx = W / fw, sz = H / fz;
  return canvasTex(W, H, (g) => {
    const X = (x) => (x + fw / 2) * sx, Z = (z) => (z + fz / 2) * sz;
    if (linesOnly) {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      g.strokeStyle = '#ffffff';
    } else if (theme.floor === 'turf') {
      // mowed stripes + grain
      const stripes = 14;
      for (let i = 0; i < stripes; i++) {
        g.fillStyle = theme.turf[i % 2];
        g.fillRect(0, (i * H) / stripes, W, H / stripes + 1);
      }
      const img = g.getImageData(0, 0, W, H);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = (Math.random() - 0.5) * 22;
        d[i] += n; d[i + 1] += n * 1.2; d[i + 2] += n * 0.6;
      }
      g.putImageData(img, 0, 0);
      // team tint near each goal
      for (const [team, z0] of [[0, -fz / 2], [1, fz / 2]]) {
        const grad = g.createLinearGradient(0, Z(z0), 0, Z(z0 * 0.45));
        const col = team ? '255,140,40' : '50,140,255';
        grad.addColorStop(0, `rgba(${col},0.32)`);
        grad.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = grad;
        g.fillRect(0, Math.min(Z(z0), Z(z0 * 0.45)), W, Math.abs(Z(z0) - Z(z0 * 0.45)));
      }
      g.strokeStyle = 'rgba(255,255,255,0.9)';
    } else if (theme.floor === 'ice') {
      const grad = g.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#a9c8e6'); grad.addColorStop(0.5, '#93b8dc'); grad.addColorStop(1, '#a4c4e4');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1;
      for (let i = 0; i < 900; i++) { // skate scratches
        const x = Math.random() * W, y = Math.random() * H, a = Math.random() * Math.PI, l = rnd(20, 140);
        g.globalAlpha = rnd(0.15, 0.5);
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rnd(-10, 10), y + Math.sin(a) * l * 0.5 + rnd(-10, 10), x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
      }
      g.globalAlpha = 1;
      for (const [team, z0] of [[0, -fz / 2], [1, fz / 2]]) {
        const grad2 = g.createLinearGradient(0, Z(z0), 0, Z(z0 * 0.5));
        const col = team ? '255,120,30' : '40,120,255';
        grad2.addColorStop(0, `rgba(${col},0.35)`); grad2.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = grad2; g.fillRect(0, Math.min(Z(z0), Z(z0 * 0.5)), W, Math.abs(Z(z0) - Z(z0 * 0.5)));
      }
      g.strokeStyle = 'rgba(200,40,60,0.85)';
    } else {
      // neon: dark glossy tiles with a faint grid
      g.fillStyle = '#0a0b1c'; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(120,130,255,0.13)'; g.lineWidth = 2;
      const step = 4 * sx;
      for (let x = 0; x < W; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      for (let y = 0; y < H; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      for (const [team, z0] of [[0, -fz / 2], [1, fz / 2]]) {
        const grad = g.createLinearGradient(0, Z(z0), 0, Z(0));
        const col = team ? '255,120,30' : '40,140,255';
        grad.addColorStop(0, `rgba(${col},0.28)`); grad.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = grad; g.fillRect(0, Math.min(Z(z0), Z(0)), W, Math.abs(Z(z0)));
      }
      g.strokeStyle = 'rgba(220,230,255,0.85)';
    }
    // field markings
    g.lineWidth = 0.32 * sx;
    g.strokeRect(X(-fw / 2 + 1.2), Z(-fz / 2 + 1.2), (fw - 2.4) * sx, (fz - 2.4) * sz);
    g.beginPath(); g.moveTo(X(-fw / 2 + 1.2), Z(0)); g.lineTo(X(fw / 2 - 1.2), Z(0)); g.stroke();
    g.beginPath(); g.ellipse(X(0), Z(0), 9 * sx, 9 * sz, 0, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.ellipse(X(0), Z(0), 0.8 * sx, 0.8 * sz, 0, 0, Math.PI * 2); g.fillStyle = g.strokeStyle; g.fill();
    for (const s of [-1, 1]) {
      const zEdge = s * (fz / 2 - 1.2);
      const bw = A.goalW * 2.2, bd = 13;
      g.strokeRect(X(-bw), Math.min(Z(zEdge), Z(zEdge - s * bd)), bw * 2 * sx, bd * sz);
      g.strokeRect(X(-A.goalW - 1), Math.min(Z(zEdge), Z(zEdge - s * 5)), (A.goalW + 1) * 2 * sx, 5 * sz);
      g.beginPath(); g.ellipse(X(0), Z(zEdge - s * bd), 6 * sx, 6 * sz, 0, s < 0 ? 0 : Math.PI, s < 0 ? Math.PI : Math.PI * 2); g.stroke();
    }
    // centre logo
    g.save();
    g.translate(X(0), Z(0));
    g.rotate(-Math.PI / 2);
    g.font = `900 ${Math.round(3.2 * sx)}px system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.globalAlpha = linesOnly ? 1 : theme.floor === 'neon' ? 0.55 : 0.35;
    g.fillStyle = theme.floor === 'ice' ? '#5577aa' : '#ffffff';
    g.fillText('TURBO GOAL', 0, 0);
    g.restore();
  });
}

function netTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 5;
    for (let i = 0; i <= 8; i++) {
      const p = (i * w) / 8;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, h); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(w, p); g.stroke();
    }
  }, { repeat: [4, 2] });
}

function hexTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#9aa8c8'; g.lineWidth = 4;
    const r = 32, dx = r * Math.sqrt(3);
    for (let row = -1; row < h / (r * 1.5) + 1; row++) {
      for (let col = -1; col < w / dx + 1; col++) {
        const cx = col * dx + (row % 2 ? dx / 2 : 0), cy = row * r * 1.5;
        g.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
        g.closePath(); g.stroke();
      }
    }
  }, { repeat: [10, 3] });
}

// ------------------------------------------------------------------ rounded-box shell
function roundPoint(v, h, r) {
  const cx = Math.max(-(h.x - r), Math.min(h.x - r, v.x));
  const cy = Math.max(-(h.y - r), Math.min(h.y - r, v.y));
  const cz = Math.max(-(h.z - r), Math.min(h.z - r, v.z));
  const d = new THREE.Vector3(v.x - cx, v.y - cy, v.z - cz);
  const l = d.length() || 1;
  d.multiplyScalar(1 / l);
  return { p: new THREE.Vector3(cx + d.x * r, cy + d.y * r, cz + d.z * r), n: d };
}

function buildShell(A, theme) {
  const h = new THREE.Vector3(A.hx, A.hy, A.hz);
  const seg = (len) => Math.max(8, Math.round(len / 1.1));
  const box = new THREE.BoxGeometry(2 * h.x, 2 * h.y, 2 * h.z, seg(2 * h.x), seg(2 * h.y), seg(2 * h.z)).toNonIndexed();
  const pos = box.attributes.position;
  const outP = [], outN = [], outC = [], outUV = [];
  const tmp = new THREE.Vector3();
  const base = new THREE.Color(theme.wall);
  const teamC = TEAM_COLORS;
  const verts = [];
  for (let i = 0; i < pos.count; i++) {
    tmp.fromBufferAttribute(pos, i);
    const rp = roundPoint(tmp, h, A.r);
    rp.p.y += A.hy;
    verts.push(rp);
  }
  for (let i = 0; i < verts.length; i += 3) {
    const a = verts[i], b = verts[i + 1], c = verts[i + 2];
    const cy = (a.p.y + b.p.y + c.p.y) / 3, cz = (a.p.z + b.p.z + c.p.z) / 3, cx = (a.p.x + b.p.x + c.p.x) / 3;
    // skip the flat floor (drawn separately) and the goal mouths
    if (a.p.y < 0.01 && b.p.y < 0.01 && c.p.y < 0.01) continue;
    if (Math.abs(cx) < A.goalW - 0.05 && cy < A.goalH - 0.05 && Math.abs(cz) > A.hz - A.r - 1.6) continue;
    for (const v of [a, b, c]) {
      outP.push(v.p.x, v.p.y, v.p.z);
      outN.push(v.n.x, v.n.y, v.n.z);
      // colour: dark ramps with team tint toward each end, glassy walls, faint ceiling
      const y = v.p.y;
      const t = THREE.MathUtils.clamp(v.p.z / A.hz, -1, 1);
      const col = base.clone();
      if (Math.abs(t) > 0.2) col.lerp(teamC[t > 0 ? 1 : 0], 0.22 * (Math.abs(t) - 0.2) / 0.8);
      let alpha;
      if (y < A.r * 0.95) alpha = 1;
      else if (y > 2 * A.hy - A.r * 0.6) alpha = 0.035;
      else alpha = 0.22;
      outC.push(col.r, col.g, col.b, alpha);
      outUV.push(v.p.x * 0.02 + v.p.z * 0.02, v.p.y * 0.05);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(outN, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(outC, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(outUV, 2));
  return g;
}

// a glowing tube along the arena surface (offset slightly inward)
function surfaceTube(A, pts, radius, color, intensity) {
  const curve = new THREE.CatmullRomCurve3(pts, false);
  const geo = new THREE.TubeGeometry(curve, Math.max(8, pts.length * 2), radius, 6, false);
  const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: intensity, roughness: 0.5 });
  const m = new THREE.Mesh(geo, mat);
  m.userData.trim = true; // static: merged by colour at the end of buildArena
  return m;
}
// merge the static glowing trims that share a colour into one mesh each (~28 draw calls -> ~6)
function mergeTrims(group) {
  const by = new Map();
  for (const o of [...group.children]) {
    if (!o.isMesh || !o.userData.trim) continue;
    const k = o.material.emissive.getHexString() + '/' + o.material.emissiveIntensity;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(o);
  }
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const geos = list.map((o) => { o.updateMatrix(); return o.geometry.clone().applyMatrix4(o.matrix); });
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, list[0].material);
    for (const o of list) { group.remove(o); o.geometry.dispose(); if (o.material !== m.material) o.material.dispose(); }
    for (const g of geos) g.dispose();
    group.add(m);
  }
}
function onSurface(A, x, y, z, inset = 0.12) {
  const h = new THREE.Vector3(A.hx, A.hy, A.hz);
  const rp = roundPoint(new THREE.Vector3(x, y - A.hy, z), h, A.r);
  rp.p.y += A.hy;
  rp.p.addScaledVector(rp.n, -inset);
  return rp.p;
}

// ------------------------------------------------------------------ stadium
export function buildArena(A, theme, lite = false) {
  const group = new THREE.Group();
  const anims = [];
  const flat = { hx: A.hx - A.r, hz: A.hz - A.r };

  // pitch
  const floorTex = pitchTexture(A, theme);
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: floorTex,
    roughness: theme.floor === 'turf' ? 0.92 : theme.floor === 'ice' ? 0.22 : 0.35,
    metalness: theme.floor === 'neon' ? 0.2 : 0,
    clearcoat: theme.floor === 'ice' ? 0.6 : theme.floor === 'neon' ? 0.6 : 0,
    clearcoatRoughness: 0.1,
    emissive: theme.floor === 'neon' ? 0xffffff : 0x000000,
    emissiveMap: theme.floor === 'neon' ? pitchTexture(A, theme, true) : null,
    emissiveIntensity: theme.floor === 'neon' ? 0.7 : 0,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * flat.hx, 2 * flat.hz), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // curved walls / ramps / ceiling
  const shellMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, transparent: true, roughness: 0.32, metalness: 0.25, side: THREE.BackSide,
    depthWrite: false, clearcoat: 0.5, map: hexTexture(),
  });
  const shell = new THREE.Mesh(buildShell(A, theme), shellMat);
  shell.receiveShadow = true;
  shell.renderOrder = 1;
  group.add(shell);
  // solid ramps also need depth: a second opaque pass for the lower band only
  const rampMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3, side: THREE.BackSide, map: shellMat.map });
  const rampGeo = buildShell(A, theme);
  {
    // keep only triangles in the opaque band
    const p = rampGeo.attributes.position.array, c = rampGeo.attributes.color.array;
    const keepP = [], keepN = [], keepC = [], keepUV = [];
    const n = rampGeo.attributes.normal.array, uv = rampGeo.attributes.uv.array;
    for (let i = 0; i < p.length / 9; i++) {
      let ok = true;
      for (let k = 0; k < 3; k++) if (c[(i * 3 + k) * 4 + 3] < 1) ok = false;
      if (!ok) continue;
      for (let k = 0; k < 9; k++) { keepP.push(p[i * 9 + k]); keepN.push(n[i * 9 + k]); }
      for (let k = 0; k < 12; k++) keepC.push(c[i * 12 + k]);
      for (let k = 0; k < 6; k++) keepUV.push(uv[i * 6 + k]);
    }
    rampGeo.setAttribute('position', new THREE.Float32BufferAttribute(keepP, 3));
    rampGeo.setAttribute('normal', new THREE.Float32BufferAttribute(keepN, 3));
    rampGeo.setAttribute('color', new THREE.Float32BufferAttribute(keepC, 4));
    rampGeo.setAttribute('uv', new THREE.Float32BufferAttribute(keepUV, 2));
  }
  const ramp = new THREE.Mesh(rampGeo, rampMat);
  ramp.receiveShadow = true;
  group.add(ramp);

  // glowing trims: floor seam, top of ramps, ribs up the walls
  const neon = theme.floor === 'neon';
  const trimI = neon ? 3.2 : 1.8;
  const ringAt = (y, inset) => {
    const pts = [];
    const N = 120;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      // walk a superellipse-ish loop and project onto the surface
      const x = Math.cos(a) * A.hx * 1.5, z = Math.sin(a) * A.hz * 1.5;
      const p = onSurface(A, Math.max(-A.hx, Math.min(A.hx, x)), y, Math.max(-A.hz, Math.min(A.hz, z)), inset);
      pts.push(p);
    }
    return pts;
  };
  // split the ring into two halves for team colours, skipping the goal mouths
  const ringY = [A.r * 0.95, 2 * A.hy - A.r * 0.4];
  for (const y of ringY) {
    const pts = ringAt(y, 0.15);
    let cur = [], curTeam = null;
    const flush = () => { if (cur.length > 2) group.add(surfaceTube(A, cur, 0.09, curTeam === 2 ? new THREE.Color(0xffffff) : TEAM_COLORS[curTeam], trimI)); cur = []; };
    for (const p of pts) {
      const team = p.z > 6 ? 1 : p.z < -6 ? 0 : 2;
      const inMouth = y < A.goalH + 0.5 && Math.abs(p.x) < A.goalW + 0.3 && Math.abs(p.z) > A.hz - 3;
      if (inMouth || team !== curTeam) { flush(); curTeam = team; if (inMouth) continue; }
      cur.push(p);
    }
    flush();
  }
  // vertical ribs on the side walls
  for (const sx of [-1, 1]) {
    for (let z = -A.hz + A.r + 4; z <= A.hz - A.r - 4; z += 9) {
      const pts = [];
      for (let y = A.r; y <= 2 * A.hy - A.r; y += 1) pts.push(onSurface(A, sx * A.hx, y, z, 0.12));
      const team = z > 6 ? 1 : z < -6 ? 0 : 2;
      group.add(surfaceTube(A, pts, 0.05, team === 2 ? new THREE.Color(0xffffff) : TEAM_COLORS[team], trimI * 0.6));
    }
  }

  // goals
  const nets = [];
  for (const team of [0, 1]) { const goal = buildGoal(A, team, theme); nets.push(goal.userData.net); group.add(goal); }

  // boost pads
  const pads = buildPads(A, theme);
  group.add(pads.group);

  // stands, crowd, lights, screens
  const stands = buildStands(A, theme, lite);
  group.add(stands.group);
  // paint the score screens right away: a blank canvas texture shows as a black slab in the sky
  // during the intro flyover (the HUD only repaints them once the match clock runs)
  stands.setScore([0, 0], '', 'TURBO GOAL');

  mergeTrims(group);
  return { group, pads, stands, floorMat, anims, nets };
}

// push the back net of the goal at z's end out around (x, y), then let it spring back.
// Returns a per-frame step for the view's animation list (false when finished).
export function netBulge(net, x, y, power = 1) {
  const pos = net.geo.attributes.position, base = net.base;
  let t = 0;
  return (dt) => {
    t += dt;
    const amp = 1.6 * power * Math.exp(-t * 2.6) * Math.cos(t * 9);
    const done = t > 1.8;
    for (let i = 0; i < pos.count; i++) {
      const bx = base[i * 3], by = base[i * 3 + 1];
      const dx = bx - (net.s < 0 ? -x : x), dy = by + net.cy - y;
      let f = done ? 0 : amp * Math.exp(-(dx * dx + dy * dy) / 14);
      if (f > 0.3) f = 0.3; // the glowing back wall sits just behind the net: snap back hard instead
      // local +z points out of the field at both ends (the blue net is turned round)
      pos.setZ(i, base[i * 3 + 2] + f);
    }
    pos.needsUpdate = true;
    return !done;
  };
}

function buildGoal(A, team, theme) {
  const g = new THREE.Group();
  const s = team === 0 ? -1 : 1;
  const col = TEAM_COLORS[team];
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 2.6, roughness: 0.3, metalness: 0.6 });
  const R = 0.28;
  const post = new THREE.CylinderGeometry(R, R, A.goalH, 16);
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(post, frameMat);
    m.position.set(sx * (A.goalW + R), A.goalH / 2, s * A.hz);
    g.add(m);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 2 * (A.goalW + R) + R * 2, 16), frameMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, A.goalH + R, s * A.hz);
  g.add(bar);
  // goal line strip
  const line = new THREE.Mesh(new THREE.BoxGeometry(2 * A.goalW, 0.04, 0.35), new THREE.MeshStandardMaterial({ color: 0, emissive: col, emissiveIntensity: 3 }));
  line.position.set(0, 0.02, s * A.hz);
  g.add(line);
  // inside: floor, back wall glow, nets
  const depth = A.goalD;
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(2 * A.goalW, depth + 0.2), new THREE.MeshStandardMaterial({ color: 0x1a1d2a, roughness: 0.7 }));
  inner.rotation.x = -Math.PI / 2;
  inner.position.set(0, 0.01, s * (A.hz + depth / 2));
  inner.receiveShadow = true;
  g.add(inner);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2 * A.goalW, A.goalH), new THREE.MeshStandardMaterial({ color: 0x05060a, emissive: col, emissiveIntensity: 0.35, roughness: 0.6 }));
  back.position.set(0, A.goalH / 2, s * (A.hz + depth - 0.05));
  if (s > 0) back.rotation.y = Math.PI;
  g.add(back);
  const netMat = new THREE.MeshStandardMaterial({ map: netTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false, color: 0xffffff, emissive: col, emissiveIntensity: 0.25, roughness: 0.8 });
  const top = new THREE.Mesh(new THREE.PlaneGeometry(2 * A.goalW, depth), netMat);
  top.rotation.x = Math.PI / 2;
  top.position.set(0, A.goalH, s * (A.hz + depth / 2));
  g.add(top);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(depth, A.goalH), netMat);
    side.rotation.y = Math.PI / 2;
    side.position.set(sx * A.goalW, A.goalH / 2, s * (A.hz + depth / 2));
    g.add(side);
  }
  const netGeo = new THREE.PlaneGeometry(2 * A.goalW, A.goalH, 16, 8);
  const backNet = new THREE.Mesh(netGeo, netMat);
  backNet.position.set(0, A.goalH / 2, s * (A.hz + depth - 0.4));
  if (s < 0) backNet.rotation.y = Math.PI; // local +z points out of the field at both ends
  g.add(backNet);
  g.userData.net = { geo: netGeo, base: Float32Array.from(netGeo.attributes.position.array), cy: A.goalH / 2, s };
  // (no point light inside the goal: the glowing frame, net and bloom carry the colour, and a
  // light here costs every lit pixel on screen)
  return g;
}

function buildPads(A, theme) {
  const group = new THREE.Group();
  const list = [];
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3c, roughness: 0.4, metalness: 0.7 });
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffb02e, emissiveIntensity: 2.2 });
  const orbMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xff9d1a, emissiveIntensity: 2.4, roughness: 0.2 });
  const smallMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffc04a, emissiveIntensity: 2 });
  for (const p of A.pads) {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    if (p.big) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.6, 0.18, 32), baseMat);
      base.position.y = 0.09; base.receiveShadow = true;
      g.add(base);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.09, 8, 48), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.2;
      g.add(ring);
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 2), orbMat);
      orb.position.y = 1.6;
      g.add(orb);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.05, 6, 40), ringMat);
      halo.position.y = 1.6;
      g.add(halo);
      list.push({ pad: p, g, orb, halo, ring });
    } else {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.12, 24), baseMat);
      base.position.y = 0.06; base.receiveShadow = true;
      g.add(base);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.05, 24), smallMat);
      disc.position.y = 0.14;
      g.add(disc);
      list.push({ pad: p, g, orb: disc });
    }
    group.add(g);
  }
  return {
    group,
    update(t, padState) {
      list.forEach((e, i) => {
        const on = !(padState ? padState[i] > 0 : e.pad.t > 0);
        e.orb.visible = on;
        if (e.halo) { e.halo.visible = on; e.halo.rotation.x = t * 1.3; e.halo.rotation.y = t * 0.9; e.orb.rotation.y = t; e.orb.position.y = 1.6 + Math.sin(t * 2 + i) * 0.15; }
        if (e.ring) e.ring.material.emissiveIntensity = on ? 2.2 : 0.4;
      });
    },
  };
}

function buildStands(A, theme, lite = false) {
  const group = new THREE.Group();
  // stepped seating bowl following a rounded rectangle around the arena
  const gap = 4, cr = 14;
  const inX = A.hx + gap, inZ = A.hz + A.goalD + gap;
  const steps = 14, stepD = 1.6, stepH = 1.1, baseY = 2.5;
  const loop = [];
  const N = 160;
  // rounded rectangle perimeter samples (position + outward normal)
  const per = 4 * (inX - cr) + 4 * (inZ - cr) + 2 * Math.PI * cr;
  for (let i = 0; i < N; i++) {
    const s = (i / N) * per;
    loop.push(rrPoint(inX, inZ, cr, s));
  }
  const pos = [], idx = [], col = [];
  const prof = [];
  prof.push([0, 0]);
  prof.push([0, baseY]);
  for (let k = 0; k < steps; k++) {
    prof.push([k * stepD, baseY + (k + 1) * stepH]);
    prof.push([(k + 1) * stepD, baseY + (k + 1) * stepH]);
  }
  prof.push([steps * stepD + 1, baseY + steps * stepH + 4]);
  const seatA = new THREE.Color(theme.floor === 'neon' ? 0x15152e : 0x3a4256), seatB = new THREE.Color(theme.floor === 'neon' ? 0x1c1c3a : 0x2b3244);
  for (let i = 0; i <= N; i++) {
    const L = loop[i % N];
    for (let j = 0; j < prof.length; j++) {
      const [o, y] = prof[j];
      pos.push(L.x + L.nx * o, y, L.z + L.nz * o);
      const c = j % 2 ? seatA : seatB;
      col.push(c.r, c.g, c.b);
    }
  }
  const P = prof.length;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < P - 1; j++) {
      const a = i * P + j, b = (i + 1) * P + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const bowl = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  bowl.receiveShadow = true;
  group.add(bowl);

  // crowd: instanced fans on every step
  const fanGeo = new THREE.CapsuleGeometry(0.32, 0.55, 1, lite ? 4 : 6); // low-poly: thousands of fans, seen from far away
  fanGeo.translate(0, 0.6, 0);
  const fanMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const uni = { uTime: { value: 0 }, uCheer: { value: 0 }, uCheerSide: { value: 0 }, uWave: { value: 99 } };
  fanMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uni.uTime; sh.uniforms.uCheer = uni.uCheer; sh.uniforms.uCheerSide = uni.uCheerSide; sh.uniforms.uWave = uni.uWave;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uCheer; uniform float uCheerSide; uniform float uWave;\nattribute float aPhase;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float side = sign(instanceMatrix[3].z);
        float hype = 0.12 + uCheer * (uCheerSide == 0.0 ? 1.0 : (side == uCheerSide ? 1.4 : 0.25));
        transformed.y += max(0.0, sin(uTime * (5.0 + aPhase * 3.0) + aPhase * 40.0)) * hype;
        // stadium wave travelling around the bowl
        float ang = atan(instanceMatrix[3].z, instanceMatrix[3].x);
        float dw = mod(ang - uWave + 3.14159, 6.28318) - 3.14159;
        transformed.y += exp(-dw * dw * 18.0) * 1.1 * step(uWave, 3.3);
        transformed.y *= 1.0;`);
  };
  const seats = [];
  for (let i = 0; i < N; i++) {
    const L = loop[i];
    for (let k = 1; k < steps; k++) {
      for (let s = 0; s < 3; s++) {
        if (Math.random() < (lite ? 0.5 : 0.12)) continue; // Fast quality (phones): half the crowd
        const along = (s - 1) * 1.05 + rnd(-0.2, 0.2);
        const o = k * stepD + stepD * 0.5;
        seats.push([L.x + L.nx * o - L.nz * along, baseY + (k + 1) * stepH, L.z + L.nz * o + L.nx * along, L.z]);
      }
    }
  }
  const fans = new THREE.InstancedMesh(fanGeo, fanMat, seats.length);
  const m = new THREE.Matrix4();
  const phases = new Float32Array(seats.length);
  const palette = [0xffffff, 0x222222, 0xffd43b, 0xe64980, 0x51cf66, 0x845ef7];
  const c = new THREE.Color();
  seats.forEach((s, i) => {
    m.makeTranslation(s[0], s[1], s[2]);
    fans.setMatrixAt(i, m);
    const z = s[3];
    const r = Math.random();
    if (z < -12 && r < 0.6) c.copy(TEAM_COLORS[0]).offsetHSL(rnd(-0.02, 0.02), 0, rnd(-0.15, 0.1));
    else if (z > 12 && r < 0.6) c.copy(TEAM_COLORS[1]).offsetHSL(rnd(-0.02, 0.02), 0, rnd(-0.15, 0.1));
    else if (r < 0.75) c.copy(TEAM_COLORS[Math.random() < 0.5 ? 0 : 1]);
    else c.setHex(palette[Math.floor(Math.random() * palette.length)]);
    fans.setColorAt(i, c);
    phases[i] = Math.random();
  });
  fanGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  fans.frustumCulled = false;
  group.add(fans);

  // roof ring with floodlights
  const topY = baseY + steps * stepH + 4;
  const roofOff = steps * stepD + 1;
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dd, emissiveIntensity: theme.floor === 'neon' ? 3.5 : 2.4 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2e3a, metalness: 0.8, roughness: 0.35 });
  const roofPts = [];
  for (let i = 0; i <= N; i++) { const L = loop[i % N]; roofPts.push(new THREE.Vector3(L.x + L.nx * roofOff, topY + 0.4, L.z + L.nz * roofOff)); }
  const roof = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(roofPts, true), 200, 0.7, 8, true), frameMat);
  group.add(roof);
  for (let i = 0; i < N; i += 8) {
    const L = loop[i];
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.2, 0.3), lightMat);
    lamp.position.set(L.x + L.nx * (roofOff - 0.5), topY + 1.6, L.z + L.nz * (roofOff - 0.5));
    lamp.lookAt(0, 0, 0);
    group.add(lamp);
  }
  // neon accent band along the front of the stands
  const bandPts = loop.map((L) => new THREE.Vector3(L.x, baseY + 0.05, L.z));
  bandPts.push(bandPts[0].clone());
  const bandMat = new THREE.MeshStandardMaterial({ color: 0, emissive: theme.floor === 'neon' ? 0xb44bff : 0xffffff, emissiveIntensity: theme.floor === 'neon' ? 3 : 1.2 });
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bandPts, true), 200, 0.12, 6, true), bandMat));

  // score screens above each side
  const screens = [];
  for (const sx of [-1, 1]) {
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 384;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(22, 8.25), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    scr.position.set(sx * (inX + roofOff * 0.65), topY + 7, 0);
    scr.lookAt(0, topY * 0.6, 0);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(23, 9.2, 0.6), frameMat);
    frame.position.copy(scr.position).addScaledVector(new THREE.Vector3(sx, 0, 0), 0.4);
    frame.lookAt(0, topY * 0.6, 0);
    group.add(frame, scr);
    screens.push({ cv, tex });
  }
  // sweeping spotlight beams from the roof. pow() inputs are clamped: with 4x MSAA, Apple GPUs
  // evaluate edge samples slightly outside the triangle, so vY dips below 0 and pow() returned
  // NaN; bloom then smeared the NaN over the whole frame (the all-black match screen on Macs).
  const beamMat = (c) => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(c) }, uI: { value: 0.3 } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uI; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(clamp(abs(dot(vN, vV)), 0.0, 1.0), 1.2); float a = uI * pow(clamp(vY, 0.0, 1.0), 1.3) * rim; gl_FragColor = vec4(uColor * a, a); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const beams = [];
  const beamGeo = new THREE.ConeGeometry(5, 70, 24, 1, true);
  beamGeo.translate(0, -35, 0);
  for (let i = 0; i < 8; i++) {
    const L = loop[Math.floor((i / 8) * N + N / 16) % N];
    const pivot = new THREE.Group();
    pivot.position.set(L.x + L.nx * roofOff, topY + 2, L.z + L.nz * roofOff);
    const beam = new THREE.Mesh(beamGeo, beamMat(0xffffff));
    pivot.add(beam);
    const lampHead = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.1, 1.2, 16), lightMat);
    pivot.add(lampHead);
    group.add(pivot);
    beams.push({ pivot, beam, phase: i * 1.7, base: Math.atan2(-L.z, -L.x) });
  }
  // team flags on poles around the rim
  const flagGeo = new THREE.PlaneGeometry(3.2, 1.9, 16, 6);
  flagGeo.translate(1.6, 0, 0);
  const flagUni = { uTime: uni.uTime };
  const flagMat = (c) => {
    const m = new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, roughness: 0.7, emissive: c, emissiveIntensity: 0.15 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = flagUni.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fw = position.x / 3.2; transformed.z += sin(position.x * 2.2 - uTime * 7.0 + position.y) * 0.28 * fw; transformed.y -= fw * fw * 0.2;');
    };
    return m;
  };
  const flagM = [flagMat(TEAM_COLORS[0]), flagMat(TEAM_COLORS[1]), flagMat(new THREE.Color(0xffffff))];
  for (let i = 0; i < N; i += 10) {
    const L = loop[i];
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6, 8), frameMat);
    pole.position.set(L.x + L.nx * (roofOff + 1), topY + 3.5, L.z + L.nz * (roofOff + 1));
    group.add(pole);
    const flag = new THREE.Mesh(flagGeo, flagM[L.z < -10 ? 0 : L.z > 10 ? 1 : 2]);
    flag.position.set(pole.position.x, topY + 5.6, pole.position.z);
    flag.rotation.y = Math.atan2(L.nz, -L.nx) + 0.4;
    group.add(flag);
  }
  let partyT = 0, partyTeam = -1, waveNext = 8;
  return {
    group, uni,
    party(team) { partyT = 4; partyTeam = team; },
    update(t, dt) {
      partyT = Math.max(0, partyT - dt);
      for (const b of beams) {
        const sp = partyT > 0 ? 2.2 : 0.35;
        // sweep a target point around the pitch and aim the beam at it
        _tg.set(Math.sin(t * sp + b.phase) * A.hx * 0.7, 0, Math.cos(t * sp * 0.8 + b.phase * 1.3) * A.hz * 0.7);
        _dir.copy(_tg).sub(b.pivot.position).normalize();
        b.pivot.quaternion.setFromUnitVectors(_down, _dir);
        const u = b.beam.material.uniforms;
        if (partyT > 0) { u.uColor.value.copy(partyTeam >= 0 && (Math.floor(t * 6) + b.phase) % 2 > 1 ? TEAM_COLORS[partyTeam] : _wht); u.uI.value = 0.7; }
        else { u.uColor.value.set(0xffffff); u.uI.value = theme.floor === 'neon' ? 0.5 : 0.22; }
      }
      lightMat.emissiveIntensity = (theme.floor === 'neon' ? 3.5 : 2.4) * (partyT > 0 ? 1 + 0.8 * Math.max(0, Math.sin(t * 18)) : 1);
      // occasional stadium wave
      if (t > waveNext) { uni.uWave.value = -Math.PI; waveNext = t + 35 + Math.random() * 30; }
      if (uni.uWave.value < Math.PI + 0.2) uni.uWave.value += dt * 1.4; else uni.uWave.value = 99;
    },
    setScore(score, time, label) {
      for (const s of screens) {
        const g = s.cv.getContext('2d');
        const W = s.cv.width, H = s.cv.height;
        const grad = g.createLinearGradient(0, 0, W, 0);
        grad.addColorStop(0, '#0c3d8a'); grad.addColorStop(0.5, '#10131f'); grad.addColorStop(1, '#8a3d08');
        g.fillStyle = grad; g.fillRect(0, 0, W, H);
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '900 190px system-ui, sans-serif';
        g.fillText(String(score[0]), W * 0.2, H * 0.52);
        g.fillText(String(score[1]), W * 0.8, H * 0.52);
        g.font = '800 92px system-ui, sans-serif';
        g.fillText(time, W / 2, H * 0.42);
        g.font = '700 46px system-ui, sans-serif';
        g.fillStyle = '#ffd43b';
        g.fillText(label || 'TURBO GOAL', W / 2, H * 0.78);
        s.tex.needsUpdate = true;
      }
    },
  };
}

function rrPoint(hx, hz, r, s) {
  // walk the rounded rectangle perimeter starting at (+hx, -hz+r) going +z
  const sx = 2 * (hz - r), sz = 2 * (hx - r), arc = (Math.PI / 2) * r;
  const segs = [
    ['line', hx, -(hz - r), 0, 1, sx],
    ['arc', hx - r, hz - r, 0, arc],
    ['line', hx - r, hz, -1, 0, sz],
    ['arc', -(hx - r), hz - r, Math.PI / 2, arc],
    ['line', -hx, hz - r, 0, -1, sx],
    ['arc', -(hx - r), -(hz - r), Math.PI, arc],
    ['line', -(hx - r), -hz, 1, 0, sz],
    ['arc', hx - r, -(hz - r), Math.PI * 1.5, arc],
  ];
  for (const sg of segs) {
    const len = sg[0] === 'line' ? sg[5] : sg[4];
    if (s <= len) {
      if (sg[0] === 'line') {
        const x = sg[1] + sg[3] * s, z = sg[2] + sg[4] * s;
        // outward normal: rotate direction
        return { x, z, nx: sg[4], nz: -sg[3] };
      }
      const a = sg[3] + s / r;
      return { x: sg[1] + Math.cos(a) * r, z: sg[2] + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) };
    }
    s -= len;
  }
  return { x: hx, z: -(hz - r), nx: 1, nz: 0 };
}
