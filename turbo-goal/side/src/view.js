// Side Kick rendering: a side-on stadium seen through the glass, Turbo Goal's cars and ball,
// particles, goal explosions and a camera that slides along with the play.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CarView } from '../../src/cars.js';
import { guardContext } from '../../../shared/glguard.js';
import { shakeScale, flashScale } from '../../../shared/feel.js';
import { W, H, GY0, GY1, GD, BALL_R, RB, outline, inside } from './sim.js';

export const TEAM_HEX = ['#2f8cff', '#ff8a1f'];
export const TEAM_COLORS = [new THREE.Color(0x2f8cff), new THREE.Color(0xff8a1f)];
const DZ = 5.2; // half depth of the stadium (the play happens at z = 0)

export const THEMES = {
  dusk: {
    id: 'dusk', name: 'Dusk Dome', sky: [0x0d1030, 0x3a2a6a, 0xff8a5c], turf: [0x2f8f3a, 0x37a043], wall: 0x232a45, back: ['#141a3a', '#2a2050'],
    hemi: [0xbfc8ff, 0x302040, 0.9], sun: 0xffe2c4, sunI: 2.4, exposure: 1.05, frame: 0x161a2c, env: 0.55,
  },
  neon: {
    id: 'neon', name: 'Neon Night', sky: [0x02030a, 0x0a0f2a, 0x3a0f5a], turf: [0x1f5f6f, 0x247080], wall: 0x14182c, back: ['#070a1c', '#170a30'],
    hemi: [0x8fb0ff, 0x100820, 0.7], sun: 0xc8d8ff, sunI: 2.0, exposure: 1.1, frame: 0x0b0d1a, env: 0.45,
  },
  day: {
    id: 'day', name: 'Sunny Park', sky: [0x5fb0ff, 0xa8dcff, 0xe8f6ff], turf: [0x4aa83a, 0x58b846], wall: 0x3a4a66, back: ['#3a5f8a', '#6a9ac8'],
    hemi: [0xffffff, 0x406040, 1.1], sun: 0xfff2dd, sunI: 2.8, exposure: 1.0, frame: 0x2a3348, env: 0.7,
  },
};

// ------------------------------------------------------------------ particles (additive / soft sprites)
const SPRITE_VS = `
  attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
  varying float vAlpha; varying vec3 vColor; uniform float uScale;
  void main(){ vAlpha = aAlpha; vColor = aColor; vec4 mv = modelViewMatrix * vec4(position,1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
const SPRITE_FS = `
  varying float vAlpha; varying vec3 vColor; uniform float uSoft;
  void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard;
    float a = (1.0 - smoothstep(uSoft, 1.0, r)) * clamp(vAlpha, 0.0, 1.0); gl_FragColor = vec4(vColor * a, a); }`;
class Particles {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 3); this.s = new Float32Array(max); this.a = new Float32Array(max);
    this.life = new Float32Array(max); this.age = new Float32Array(max); this.grow = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.s0 = new Float32Array(max); this.a0 = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.c, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.uni = { uScale: { value: 400 }, uSoft: { value: additive ? 0.0 : 0.35 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: SPRITE_VS, fragmentShader: SPRITE_FS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.CustomBlending });
    if (!additive) { m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; }
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false; this.points.renderOrder = 5;
  }
  emit(x, y, z, vx, vy, vz, col, size, life, o = {}) {
    let i = this.n;
    if (i >= this.max) i = Math.floor(Math.random() * this.max); else this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.c[i * 3] = col.r; this.c[i * 3 + 1] = col.g; this.c[i * 3 + 2] = col.b;
    this.s0[i] = size; this.s[i] = size; this.life[i] = life; this.age[i] = 0; this.a0[i] = o.alpha ?? 1; this.a[i] = this.a0[i];
    this.grow[i] = o.grow ?? 0; this.grav[i] = o.grav ?? 0; this.drag[i] = o.drag ?? 1;
  }
  update(dt) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { n--; if (i !== n) this.copy(n, i); i--; continue; }
      const k = this.age[i] / this.life[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i * 3] *= dr; this.v[i * 3 + 1] = this.v[i * 3 + 1] * dr - this.grav[i] * dt; this.v[i * 3 + 2] *= dr;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.s[i] = this.s0[i] * (1 + this.grow[i] * k);
      this.a[i] = this.a0[i] * (1 - k) * (1 - k * 0.3);
    }
    this.n = n;
    this.geo.setDrawRange(0, n);
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha']) this.geo.attributes[k].needsUpdate = true;
  }
  copy(f, t) {
    for (let k = 0; k < 3; k++) { this.p[t * 3 + k] = this.p[f * 3 + k]; this.v[t * 3 + k] = this.v[f * 3 + k]; this.c[t * 3 + k] = this.c[f * 3 + k]; }
    this.s[t] = this.s[f]; this.s0[t] = this.s0[f]; this.a[t] = this.a[f]; this.a0[t] = this.a0[f]; this.life[t] = this.life[f]; this.age[t] = this.age[f];
    this.grow[t] = this.grow[f]; this.grav[t] = this.grav[f]; this.drag[t] = this.drag[f];
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

// ------------------------------------------------------------------ ball (panels + glowing seams in the last toucher's colour)
function ballMaterial() {
  const dirs = [];
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const p = ico.attributes.position;
  const seen = [];
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    if (!seen.some((s) => s.distanceTo(v) < 1e-3)) seen.push(v);
  }
  dirs.push(...seen);
  for (let i = 0; i < p.count; i += 3) {
    dirs.push(new THREE.Vector3().fromBufferAttribute(p, i).add(new THREE.Vector3().fromBufferAttribute(p, i + 1)).add(new THREE.Vector3().fromBufferAttribute(p, i + 2)).normalize());
  }
  const uni = { uDirs: { value: dirs }, uSeam: { value: new THREE.Color(0xffffff) }, uGlow: { value: 1.2 } };
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vON;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvON = objectNormal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vON; uniform vec3 uDirs[32]; uniform vec3 uSeam; uniform float uGlow;
      float panel; float seam;
      void ballPattern(){ vec3 n = normalize(vON); float d1 = -2.0, d2 = -2.0; int i1 = 0;
        for (int i = 0; i < 32; i++){ float d = dot(n, uDirs[i]) * (i < 12 ? 1.035 : 1.0);
          if (d > d1){ d2 = d1; d1 = d; i1 = i; } else if (d > d2){ d2 = d; } }
        panel = i1 < 12 ? 1.0 : 0.0; seam = 1.0 - smoothstep(0.004, 0.022, d1 - d2); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ballPattern(); diffuseColor.rgb = mix(vec3(0.93,0.94,0.97), vec3(0.09,0.1,0.15), panel); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05), seam);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uSeam * seam * uGlow + uSeam * panel * 0.18 * uGlow;`);
  };
  return { m, uni };
}

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

// ------------------------------------------------------------------ view
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _white = new THREE.Color(0xffffff), _dust = new THREE.Color(0xb8c4a0), _gold = new THREE.Color(0xffd23f), _hot = new THREE.Color(0xff3d6e);
const rand = (a) => (Math.random() - 0.5) * 2 * a;
const CAR_Z = [-0.8, 0.8, -0.25, 0.25, -1.3, 1.3];

export class View {
  constructor(container, quality = 'medium') {
    this.quality = quality;
    const lo = quality === 'low', hi = quality === 'high';
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); // MSAA is cheap for this simple scene and keeps the 2D edges crisp on phones
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, hi ? 2 : lo ? 1.5 : 1.75));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = !lo;
    r.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(r.domElement);
    this.renderer = r;
    guardContext(r.domElement, { onRestore: () => this.makeEnv() });
    this.scene = new THREE.Scene();
    this.makeEnv();
    this.camera = new THREE.PerspectiveCamera(26, 16 / 9, 5, 400);
    this.cam = { x: 0, y: H / 2, dist: 60, shake: 0, zoom: 1 };
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x333333, 0.8);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.4);
    this.sun.position.set(-14, 46, 40);
    this.sun.target.position.set(0, 6, 0);
    this.sun.castShadow = !lo;
    const sc = this.sun.shadow.camera;
    sc.left = -W - GD - 4; sc.right = W + GD + 4; sc.top = 26; sc.bottom = -18; sc.near = 10; sc.far = 140;
    this.sun.shadow.mapSize.set(hi ? 2048 : 1024, hi ? 2048 : 1024);
    this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.sparks = new Particles(lo ? 900 : 2200, true);
    this.smoke = new Particles(lo ? 300 : 800, false);
    this.confetti = new Particles(lo ? 300 : 700, false); this.confetti.uni.uSoft.value = 0.85;
    this.scene.add(this.smoke.points, this.sparks.points, this.confetti.points);

    // ball
    const bm = ballMaterial();
    this.ballUni = bm.uni;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, lo ? 32 : 48, lo ? 24 : 32), bm.m);
    this.ball.castShadow = true;
    this.ballHolder = new THREE.Group(); this.ballHolder.add(this.ball);
    this.scene.add(this.ballHolder);
    this.ballGlow = new THREE.Mesh(new THREE.PlaneGeometry(BALL_R * 5, BALL_R * 5), new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.ballGlow.position.z = -0.5;
    this.scene.add(this.ballGlow);
    this.squash = { t: 9, amp: 0, ax: 0, ay: 1 };
    this.seamCol = new THREE.Color(0xffffff);

    // shockwave rings (pool of 3)
    this.rings = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
      m.visible = false; m.renderOrder = 6; this.scene.add(m);
      this.rings.push({ m, t: 9, life: 0.6, size: 10 });
    }
    this.carViews = [];
    this.time = 0;
    this.theme = null;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }
  makeEnv() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const ps = h * this.renderer.getPixelRatio() * 0.9;
    this.sparks.uni.uScale.value = ps; this.smoke.uni.uScale.value = ps; this.confetti.uni.uScale.value = ps;
  }

  // ---------------------------------------------------------------- stadium
  setTheme(id) {
    const T = THEMES[id] || THEMES.dusk;
    if (this.theme === T) return;
    this.theme = T;
    if (this.arena) { this.scene.remove(this.arena); this.arena.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    const g = new THREE.Group();
    this.arena = g;
    this.renderer.toneMappingExposure = T.exposure;
    this.scene.environmentIntensity = T.env;
    this.hemi.color.setHex(T.hemi[0]); this.hemi.groundColor.setHex(T.hemi[1]); this.hemi.intensity = T.hemi[2];
    this.sun.color.setHex(T.sun); this.sun.intensity = T.sunI;
    // sky gradient behind everything
    this.scene.background = canvasTex(4, 256, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, hex(T.sky[0])); gr.addColorStop(0.55, hex(T.sky[1])); gr.addColorStop(1, hex(T.sky[2]));
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
    }, false);
    const pts = outline(0.3);
    const lenAt = []; let L = 0;
    for (let i = 0; i < pts.length; i++) { if (i) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lenAt.push(L); }
    // --- inner surface (floor, ramps, walls, ceiling, goal insides): one strip along the outline
    const turfTex = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(0,0,0,0.13)'; c.fillRect(0, 0, w / 2, h); // mowing stripes along the pitch
      c.fillStyle = 'rgba(255,255,255,0.0)';
      for (let i = 0; i < 1400; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    });
    const strip = (from, to, mat, colorAt, uScale) => {
      const n = to - from + 1;
      const pos = new Float32Array(n * 2 * 3), nor = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), col = new Float32Array(n * 2 * 3);
      const c = new THREE.Color();
      for (let k = 0; k < n; k++) {
        const i = from + k, [x, y] = pts[i];
        const e = 0.02;
        let gx = inside(x + e, y) - inside(x - e, y), gy = inside(x, y + e) - inside(x, y - e);
        const l = Math.hypot(gx, gy) || 1; gx /= l; gy /= l;
        for (let s = 0; s < 2; s++) {
          const j = k * 2 + s;
          pos.set([x, y, s ? DZ : -DZ - 0.2], j * 3);
          nor.set([gx, gy, 0], j * 3);
          uv.set([lenAt[i] / uScale, s], j * 2);
          colorAt(x, y, gx, gy, c);
          col.set([c.r, c.g, c.b], j * 3);
        }
      }
      const idx = [];
      for (let k = 0; k < n - 1; k++) { const a = k * 2, b = a + 1, cc = a + 2, d = a + 3; idx.push(a, cc, b, b, cc, d); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    const turfA = new THREE.Color(T.turf[0]), wallC = new THREE.Color(T.wall);
    const surfMat = new THREE.MeshStandardMaterial({ map: turfTex, vertexColors: true, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide });
    // split the outline into pitch and goal runs
    const isGoal = (p) => Math.abs(p[0]) > W + 0.02 || (Math.abs(p[0]) > W - 0.02 && p[1] > GY0 + 0.05 && p[1] < GY1 - 0.05);
    let start = 0;
    const netTex = canvasTex(128, 128, (c, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 6;
      for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * w / 4, 0); c.lineTo(i * w / 4, h); c.stroke(); c.beginPath(); c.moveTo(0, i * h / 4); c.lineTo(w, i * h / 4); c.stroke(); }
    });
    netTex.repeat.set(1, 3);
    const netMats = [0, 1].map((t) => new THREE.MeshStandardMaterial({ map: netTex, color: 0xffffff, emissive: TEAM_COLORS[t], emissiveIntensity: 0.35, roughness: 0.6, side: THREE.DoubleSide }));
    for (let i = 1; i <= pts.length; i++) {
      if (i === pts.length || isGoal(pts[i]) !== isGoal(pts[start])) {
        const goal = isGoal(pts[start]);
        const to = Math.min(pts.length - 1, i);
        if (goal) strip(Math.max(0, start - 1), to, netMats[pts[start][0] < 0 ? 0 : 1], (x, y, nx, ny, c) => c.setRGB(0.35, 0.38, 0.45), 3);
        else strip(start, to, surfMat, (x, y, nx, ny, c) => {
          // turf on the floor, fading into the stadium wall colour up the ramps
          const k = Math.min(1, Math.max(0, (ny - 0.35) / 0.5)) * (y < RB + 0.5 ? 1 : 0);
          c.copy(wallC).lerp(turfA, k);
          // team tint near each end
          const tint = Math.max(0, (Math.abs(x) - W * 0.45) / (W * 0.55)) * 0.35;
          c.lerp(TEAM_COLORS[x < 0 ? 0 : 1], tint * (1 - k * 0.6));
        }, 4);
        start = i;
      }
    }
    // pitch markings: centre line + circle on the floor (decals just above the turf)
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
    const cl = new THREE.Mesh(new THREE.PlaneGeometry(0.25, DZ * 2), lineMat); cl.rotation.x = -Math.PI / 2; cl.position.set(0, 0.02, 0); g.add(cl);
    for (const sx of [-1, 1]) {
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(0.2, DZ * 2), lineMat); bl.rotation.x = -Math.PI / 2; bl.position.set(sx * (W - RB - 3), 0.02, 0); g.add(bl);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.3, 3.55, 48), lineMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.021; g.add(ring);

    // --- back wall: the open-space shape at z = -DZ, painted
    const shape = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    const backTex = canvasTex(1024, 512, (c, w, h) => {
      const gr = c.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, T.back[0]); gr.addColorStop(1, T.back[1]);
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
      // team glow at each end
      for (const [sx, col] of [[0, TEAM_HEX[0]], [w, TEAM_HEX[1]]]) {
        const rg = c.createRadialGradient(sx, h * 0.62, 10, sx, h * 0.62, w * 0.42);
        rg.addColorStop(0, col + 'aa'); rg.addColorStop(1, col + '00');
        c.fillStyle = rg; c.fillRect(0, 0, w, h);
      }
      // hex panels
      c.strokeStyle = 'rgba(255,255,255,0.06)'; c.lineWidth = 2;
      const s = 26;
      for (let yy = 0; yy < h + s; yy += s * 1.5) for (let xx = 0; xx < w + s; xx += s * Math.sqrt(3)) {
        const ox = xx + ((yy / (s * 1.5)) % 2 ? s * Math.sqrt(3) / 2 : 0);
        c.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; c.lineTo(ox + Math.cos(a) * s, yy + Math.sin(a) * s); }
        c.closePath(); c.stroke();
      }
      // centre emblem
      c.globalAlpha = 0.22; c.strokeStyle = '#fff'; c.lineWidth = 10;
      c.beginPath(); c.arc(w / 2, h * 0.52, h * 0.22, 0, Math.PI * 2); c.stroke();
      c.font = `italic 900 ${Math.round(h * 0.13)}px "Russo One", system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff';
      c.fillText('SIDE KICK', w / 2, h * 0.53);
      c.globalAlpha = 1;
      // floodlight strips near the top
      for (let k = 0; k < 9; k++) { c.fillStyle = 'rgba(255,255,240,0.16)'; c.fillRect(w * (0.08 + k * 0.105), h * 0.05, w * 0.05, h * 0.018); }
    }, false);
    const backGeo = new THREE.ShapeGeometry(shape, 1);
    { // UVs from world x, y
      const p = backGeo.attributes.position, uv = backGeo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + W + GD) / (2 * (W + GD)), p.getY(i) / H);
    }
    const back = new THREE.Mesh(backGeo, new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.9, metalness: 0, emissive: 0xffffff, emissiveMap: backTex, emissiveIntensity: 0.35 }));
    back.position.z = -DZ - 0.2; back.receiveShadow = true;
    g.add(back);

    // --- front frame: the stadium cut-away around the pitch, with seating and a crowd above
    const fr = new THREE.Shape();
    const FX = W + GD + 60, FY0 = -40, FY1 = H + 40;
    fr.moveTo(-FX, FY0); fr.lineTo(FX, FY0); fr.lineTo(FX, FY1); fr.lineTo(-FX, FY1); fr.lineTo(-FX, FY0);
    const hole = new THREE.Path(); pts.slice().reverse().forEach(([x, y], i) => (i ? hole.lineTo(x, y) : hole.moveTo(x, y)));
    fr.holes.push(hole);
    const frameTex = canvasTex(512, 512, (c, w, h) => {
      c.fillStyle = hex(T.frame); c.fillRect(0, 0, w, h);
      for (let i = 0; i < 3000; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; c.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
      c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 2;
      for (let y = 0; y < h; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    });
    frameTex.repeat.set(1 / 24, 1 / 24);
    const frameGeo = new THREE.ExtrudeGeometry(fr, { depth: 1.2, bevelEnabled: false, curveSegments: 1 });
    const frame = new THREE.Mesh(frameGeo, [new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.8, metalness: 0.2 }), new THREE.MeshStandardMaterial({ color: T.frame, roughness: 0.7, metalness: 0.3 })]);
    frame.position.z = DZ; g.add(frame);
    // glowing rim along the cut-away edge, blue on the left half fading to orange on the right
    {
      const n = pts.length;
      const pos = new Float32Array(n * 2 * 3), col = new Float32Array(n * 2 * 3);
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const [x, y] = pts[i];
        const e = 0.02; let gx = inside(x + e, y) - inside(x - e, y), gy = inside(x, y + e) - inside(x, y - e); const l = Math.hypot(gx, gy) || 1; gx /= l; gy /= l;
        pos.set([x - gx * 0.05, y - gy * 0.05, DZ + 1.25, x - gx * 0.45, y - gy * 0.45, DZ + 1.25], i * 6);
        const k = Math.min(1, Math.max(0, x / (W * 1.4) + 0.5));
        c.copy(TEAM_COLORS[0]).lerp(TEAM_COLORS[1], k * k * (3 - 2 * k)).multiplyScalar(2.2);
        col.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
      }
      const idx = [];
      for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(idx);
      g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide })));
    }
    // goal frames: bright posts round each goal mouth, on the front edge
    for (const t of [0, 1]) {
      const sx = t === 0 ? -1 : 1;
      const m = new THREE.MeshBasicMaterial({ color: TEAM_COLORS[t].clone().multiplyScalar(2.4), toneMapped: false });
      const post = (x0, y0, x1, y1) => {
        const len = Math.hypot(x1 - x0, y1 - y0);
        const b = new THREE.Mesh(new THREE.BoxGeometry(len + 0.5, 0.5, 0.5), m);
        b.position.set((x0 + x1) / 2, (y0 + y1) / 2, DZ + 1.35); b.rotation.z = Math.atan2(y1 - y0, x1 - x0); g.add(b);
      };
      post(sx * W, GY0, sx * W, GY1);
      // the goal light strip on the back wall
      const strip2 = new THREE.Mesh(new THREE.PlaneGeometry(GD, 0.3), m);
      strip2.position.set(sx * (W + GD / 2), GY1 - 0.4, -DZ - 0.1); g.add(strip2);
    }
    // crowd above the ceiling and on the stands at both ends (one instanced mesh, bobbing)
    this.buildCrowd(g, T);
    this.scene.add(g);
  }
  buildCrowd(g, T) {
    const lo = this.quality === 'low';
    const rows = [], n = lo ? 160 : 360;
    const geo = new THREE.CapsuleGeometry(0.3, 0.42, 2, 6);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      // stands: above the ceiling, sloping up towards the camera, and above each goal end
      const band = Math.random();
      let x, y, z;
      if (band < 0.7) { x = (Math.random() * 2 - 1) * (W + GD + 10); const row = Math.floor(Math.random() * 5); y = H + 2.2 + row * 1.25; z = DZ + 1.6 + row * 0.9; }
      else { const sx = Math.random() < 0.5 ? -1 : 1; x = sx * (W + GD + 2 + Math.random() * 12); const row = Math.floor(Math.random() * 7); y = 2 + row * 2.2 + Math.random(); z = DZ + 1.6 + Math.random(); }
      const team = x < 0 ? 0 : 1;
      c.copy(Math.random() < 0.7 ? TEAM_COLORS[team] : new THREE.Color().setHSL(Math.random(), 0.4, 0.55)).multiplyScalar(0.55 + Math.random() * 0.4);
      mesh.setColorAt(i, c);
      rows.push({ x, y, z, ph: Math.random() * 6.28, sp: 2 + Math.random() * 3, team });
    }
    mesh.frustumCulled = false;
    this.crowd = { mesh, rows, hype: [0, 0] };
    this.updateCrowd(0);
    g.add(mesh);
  }
  updateCrowd(dt) {
    const C = this.crowd; if (!C) return;
    C.hype[0] = Math.max(0, C.hype[0] - dt * 0.35); C.hype[1] = Math.max(0, C.hype[1] - dt * 0.35);
    const t = this.time;
    for (let i = 0; i < C.rows.length; i++) {
      const r = C.rows[i], h = C.hype[r.team];
      const bob = Math.abs(Math.sin(t * r.sp * (1 + h) + r.ph)) * (0.08 + h * 0.9);
      _m.makeTranslation(r.x, r.y + bob, r.z);
      C.mesh.setMatrixAt(i, _m);
    }
    C.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- cars
  setCars(list) {
    // list: [{ team, body, paint }]
    for (const cv of this.carViews) this.scene.remove(cv.view.group);
    this.carViews = list.map((p, i) => {
      const view = new CarView(p.body | 0, TEAM_COLORS[p.team], p.paint || 'team');
      // cars cast shadows but never take them: under the curve of a wall the arena's own shadow turned them black
      view.group.traverse((o) => { if (o.isMesh) { o.castShadow = this.quality !== 'low'; o.receiveShadow = false; } });
      view.glow.visible = false;
      this.scene.add(view.group);
      return { view, z: CAR_Z[i % CAR_Z.length], q: new THREE.Quaternion(), init: false, smokeT: 0, team: p.team };
    });
    this.warm();
  }

  // compile every shader now (hidden things too: boost flames, rings), so the first boost or goal
  // never stalls a frame while Safari compiles
  warm() {
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try { this.renderer.compile(this.scene, this.camera); } catch (e) { /* ignore */ }
    for (const o of hidden) o.visible = false;
  }

  // ---------------------------------------------------------------- per frame
  // st: { cars: [{x,y,vx,vy,th,f,grounded,boosting,turnT,flipT}], ball: {x,y,vx,vy,ang,team}, phase, focus: [x...] }
  render(dt, st) {
    this.time += dt;
    const ps = window.innerHeight * this.renderer.getPixelRatio() * 0.9; // follows the resolution governor
    if (this.sparks.uni.uScale.value !== ps) { this.sparks.uni.uScale.value = ps; this.smoke.uni.uScale.value = ps; this.confetti.uni.uScale.value = ps; }
    const lo = this.quality === 'low';
    // cars
    st.cars.forEach((c, i) => {
      const cv = this.carViews[i]; if (!cv) return;
      const nX = c.f * Math.sin(c.th), nY = -c.f * Math.cos(c.th), uX = Math.cos(c.th), uY = Math.sin(c.th);
      _z.set(nX, nY, 0); _y.set(uX, uY, 0); _x.crossVectors(_y, _z);
      _m.makeBasis(_x, _y, _z);
      _q.setFromRotationMatrix(_m);
      if (c.turnT > 0) { _q2.setFromAxisAngle(_up, Math.PI * (c.turnT / 0.2)); _q.multiply(_q2); }
      if (!cv.init) { cv.q.copy(_q); cv.init = true; } else cv.q.slerp(_q, 1 - Math.exp(-dt * (c.grounded ? 26 : 40)));
      const fwd = c.vx * nX + c.vy * nY;
      cv.view.update(dt, { pos: _v.set(c.x, c.y, cv.z), quat: cv.q, vel: new THREE.Vector3(c.vx, c.vy, 0), steer: 0, boosting: c.boosting, grounded: c.grounded, fwdSpeed: fwd }, this.time);
      cv.view.group.visible = !c.hidden;
      // boost exhaust + trail
      if (c.boosting && !c.hidden) {
        const bx = c.x - nX * 1.5, by = c.y - nY * 1.5;
        const col = TEAM_COLORS[cv.team];
        for (let k = 0; k < (lo ? 1 : 2); k++) this.sparks.emit(bx + rand(0.15), by + rand(0.15), cv.z + rand(0.3), c.vx * 0.5 - nX * 10 + rand(2), c.vy * 0.5 - nY * 10 + rand(2), rand(1), col, 0.5, 0.3, { grow: -0.6, drag: 3 });
        if ((cv.smokeT -= dt) < 0) { cv.smokeT = 0.05; this.smoke.emit(bx, by, cv.z, -nX * 3 + rand(1), -nY * 3 + 0.4, rand(0.5), _white, 0.7, 0.6, { grow: 2, drag: 2, alpha: 0.18 }); }
      }
    });
    // ball
    const b = st.ball;
    const sq = this.squash; sq.t += dt;
    const w = sq.amp * Math.exp(-sq.t * 11) * Math.cos(sq.t * 34);
    this.ballHolder.position.set(b.x, b.y, 0);
    if (Math.abs(w) > 0.004) {
      this.ballHolder.quaternion.setFromUnitVectors(_up, _v.set(sq.ax, sq.ay, 0));
      this.ballHolder.scale.set(1 + w * 0.5, 1 - w, 1 + w * 0.5);
    } else { this.ballHolder.quaternion.identity(); this.ballHolder.scale.setScalar(1); }
    this.ball.quaternion.setFromAxisAngle(_v.set(0, 0, 1), b.ang).premultiply(_q2.copy(this.ballHolder.quaternion).invert());
    this.ballHolder.visible = !b.hidden;
    const want = b.team === 0 ? TEAM_COLORS[0] : b.team === 1 ? TEAM_COLORS[1] : _white;
    this.seamCol.lerp(want, 1 - Math.exp(-dt * 10));
    this.ballUni.uSeam.value.copy(this.seamCol);
    const sp = Math.hypot(b.vx, b.vy);
    this.ballGlow.position.set(b.x, b.y, -0.6);
    this.ballGlow.material.color.copy(this.seamCol);
    this.ballGlow.material.opacity = b.hidden ? 0 : Math.min(0.8, 0.12 + sp / 60);
    if (!b.hidden && sp > 16) {
      const hot = b.shot ? (b.shotKind === -1 ? _gold : _hot) : this.seamCol;
      const n = sp > 28 ? 2 : 1;
      for (let k = 0; k < n; k++) this.sparks.emit(b.x + rand(0.6), b.y + rand(0.6), rand(0.6), -b.vx * 0.1 + rand(1), -b.vy * 0.1 + rand(1), rand(1), hot, b.shot ? 1.0 : 0.6, b.shot ? 0.45 : 0.3, { grow: -0.5, drag: 2 });
    }
    // fx
    this.sparks.update(dt); this.smoke.update(dt); this.confetti.update(dt);
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      r.t += dt;
      const k = r.t / r.life;
      if (k >= 1) { r.m.visible = false; continue; }
      r.m.scale.setScalar(0.5 + r.size * (1 - (1 - k) * (1 - k)));
      r.m.material.opacity = (1 - k) * 0.9;
    }
    this.updateCrowd(dt);
    this.updateCamera(dt, st);
    this.renderer.render(this.scene, this.camera);
  }

  updateCamera(dt, st) {
    const cam = this.cam, a = this.camera.aspect;
    // replays push in on the action
    cam.zoom += ((st.replay ? 1.45 : 1) - cam.zoom) * (1 - Math.exp(-dt * (st.replay ? 2.2 : 6)));
    const visH = Math.min(31, Math.max(25.5, 50 / a)) / cam.zoom; // world units visible top to bottom (wide screens see the whole pitch)
    const dist = visH / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const halfW = visH / 2 * a;
    // follow: mostly the ball, pulled towards the local player's car
    const b = st.ball;
    let tx = b.x, ty = b.y;
    if (st.focus && st.focus.length) { let fx = 0, fy = 0; for (const f of st.focus) { fx += f.x; fy += f.y; } fx /= st.focus.length; fy /= st.focus.length; tx = b.x * 0.62 + fx * 0.38; ty = b.y * 0.7 + fy * 0.3; }
    const edge = W + GD + 1.5;
    const maxX = Math.max(0, edge - halfW);
    tx = Math.max(-maxX, Math.min(maxX, tx));
    const midY = H / 2 + 0.3;
    const roomY = Math.max(0, (H + 3) - visH) / 2 + 1.2;
    ty = Math.max(midY - roomY, Math.min(midY + roomY, midY + (ty - midY) * (st.replay ? 0.8 : 0.18)));
    const k = 1 - Math.exp(-dt * (st.replay ? 5 : 3.2));
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    cam.shake = Math.max(0, cam.shake - dt * 2.2);
    const s = cam.shake * cam.shake * shakeScale() * 0.6;
    this.camera.position.set(cam.x + rand(s), cam.y + rand(s), dist + DZ);
    this.camera.lookAt(cam.x + rand(s) * 0.4, cam.y, 0);
  }

  // ---------------------------------------------------------------- events
  ring(x, y, col, size = 10, life = 0.6) {
    const r = this.rings.find((q) => !q.m.visible) || this.rings[0];
    r.m.visible = true; r.t = 0; r.life = life; r.size = size;
    r.m.position.set(x, y, 0.2); r.m.material.color.copy(col).multiplyScalar(1.6);
  }
  hit(e) {
    const v = e.v || 10;
    const col = e.team === 0 ? TEAM_COLORS[0] : e.team === 1 ? TEAM_COLORS[1] : _white;
    const n = Math.min(40, 6 + v * 0.8);
    for (let i = 0; i < n; i++) this.sparks.emit(e.x, e.y, rand(0.5), e.nx * v * 0.4 + rand(6), e.ny * v * 0.4 + rand(6), rand(4), i % 3 ? col : _white, 0.45, 0.35, { drag: 3, grav: 10 });
    if (v > 18) { this.ring(e.x, e.y, e.kind === -1 ? _gold : e.kind === 1 ? _hot : col, 2 + v * 0.1, 0.35); this.cam.shake = Math.min(1, this.cam.shake + v / 70); }
    this.squash = { t: 0, amp: Math.min(0.28, v / 110), ax: e.nx, ay: e.ny };
  }
  bounce(e) {
    if (e.v > 8) this.squash = { t: 0, amp: Math.min(0.22, e.v / 120), ax: e.nx, ay: e.ny };
    if (e.v > 12) for (let i = 0; i < 8; i++) this.smoke.emit(e.x - e.nx * BALL_R, e.y - e.ny * BALL_R, rand(1), rand(3), rand(3), rand(2), _dust, 0.9, 0.6, { grow: 2, drag: 3, alpha: 0.25 });
  }
  land(c, i) {
    const cv = this.carViews[i]; if (!cv) return;
    for (let k = 0; k < 6; k++) this.smoke.emit(c.x + rand(1.2), c.y - 0.4, cv.z + rand(0.6), rand(2), 0.6 + Math.random(), rand(1), _dust, 0.8, 0.5, { grow: 1.8, drag: 3, alpha: 0.28 });
  }
  jumpFx(c, i, big) {
    const cv = this.carViews[i]; if (!cv) return;
    const col = big ? TEAM_COLORS[cv.team] : _dust;
    for (let k = 0; k < (big ? 14 : 6); k++) this.sparks.emit(c.x + rand(0.8), c.y - 0.5, cv.z + rand(0.6), rand(4), -2 - Math.random() * 3, rand(2), col, 0.4, 0.35, { drag: 3 });
  }
  // a car is demolished: a burst in its colour, a shock ring and a jolt
  demo(x, y, team) {
    const col = TEAM_COLORS[team] || _white;
    const lo = this.quality === 'low';
    for (let i = 0; i < (lo ? 40 : 90); i++) {
      const a = Math.random() * Math.PI * 2, sp = 5 + Math.random() * 22;
      this.sparks.emit(x, y, rand(0.8), Math.cos(a) * sp, Math.sin(a) * sp, rand(6), i % 3 ? col : _hot, 0.5 + Math.random() * 0.5, 0.5 + Math.random() * 0.5, { drag: 2.2, grav: 9 });
    }
    for (let i = 0; i < (lo ? 6 : 14); i++) this.smoke.emit(x + rand(1), y + rand(1), rand(0.8), rand(4), 1 + Math.random() * 3, rand(2), _dust, 1.4, 0.9, { grow: 2.4, drag: 2.5, alpha: 0.35 });
    this.ring(x, y, _hot, 7, 0.45);
    this.cam.shake = Math.min(1.4, this.cam.shake + 0.8);
  }
  goal(x, y, team) {
    const col = TEAM_COLORS[team];
    const lo = this.quality === 'low';
    for (let i = 0; i < (lo ? 160 : 380); i++) {
      const a = Math.random() * Math.PI * 2, s = 8 + Math.random() * 34;
      this.sparks.emit(x, y, rand(1.5), Math.cos(a) * s, Math.sin(a) * s, rand(10), i % 4 ? col : _white, 0.6 + Math.random() * 0.8, 0.7 + Math.random() * 0.8, { drag: 1.6, grav: 6 });
    }
    for (let i = 0; i < (lo ? 120 : 280); i++) {
      const c = new THREE.Color().setHSL(Math.random(), 0.85, 0.6);
      this.confetti.emit((Math.random() * 2 - 1) * W, H - 0.5, rand(DZ), rand(3), -Math.random() * 3, rand(1), i % 3 ? col : c, 0.35, 3 + Math.random() * 2, { drag: 0.6, grav: 2 });
    }
    this.ring(x, y, col, 16, 0.8);
    setTimeout(() => this.ring(x, y, _white, 24, 0.9), 120);
    this.cam.shake = 1.4;
    this.crowd.hype[team] = 1.6; this.crowd.hype[1 - team] = 0.2;
  }
  clearFx() { this.sparks.clear(); this.smoke.clear(); this.confetti.clear(); for (const r of this.rings) r.m.visible = false; this.squash.amp = 0; }
  // world -> screen px
  project(x, y, z, out) {
    _v.set(x, y, z).project(this.camera);
    out.x = (_v.x * 0.5 + 0.5) * window.innerWidth; out.y = (-_v.y * 0.5 + 0.5) * window.innerHeight; out.on = _v.z < 1;
    return out;
  }
}

let _glow;
function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c);
  return _glow;
}
export { flashScale };
