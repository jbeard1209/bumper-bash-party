// Everything you see: sky, goo sea, the course built from the physics colliders,
// characters, particles, cameras (incl. split screen) and post effects.
import * as THREE from 'three';
import { guardContext } from '../../shared/glguard.js';
import { shakeScale } from '../../shared/feel.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { SIDES } from './rounds.js';
import { makeWobbler, animateWobbler, makeCrown, COLORS } from './character.js';

export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const V = new THREE.Vector3(), V2 = new THREE.Vector3();
// scratch objects for the per-frame update (no allocations per frame: GC pauses show up as hitches)
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S1 = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), COL = new THREE.Color(), WHITE = new THREE.Color(0xffffff), UP = new THREE.Vector3(0, 1, 0);

// World surfaces (floors, obstacles, goo, scenery) use the standard PBR shader instead of the
// physical one: clearcoat and sheen made every pixel of the course run a second specular lobe,
// which was most of the GPU time on big Retina screens. A little less roughness keeps the candy shine.
function worldMat(o = {}) {
  const { clearcoat = 0, clearcoatRoughness, sheen, sheenColor, sheenRoughness, ...rest } = o;
  void clearcoatRoughness; void sheen; void sheenColor; void sheenRoughness;
  if (clearcoat && rest.roughness !== undefined) rest.roughness = Math.max(0.08, rest.roughness - clearcoat * 0.12);
  return new THREE.MeshStandardMaterial(rest);
}

export class Renderer {
  constructor(host, { quality = 'high', hdriBase = '../vendor/hdri/' } = {}) {
    this.quality = quality;
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.__wrTest });
    // Pretty caps at 1.5x: on a Retina Mac 2x is 1.8x the pixels through bloom and 4x MSAA,
    // which Safari can't keep at 60 fps, for sharpness that is hard to see
    r.setPixelRatio(Math.min(devicePixelRatio, quality === 'low' ? 1 : 1.5));
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(r.domElement);
    this.canvas = r.domElement;
    guardContext(r.domElement);
    const S = this.scene = new THREE.Scene();
    this.pmrem = new THREE.PMREMGenerator(r);
    this.roomEnv = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    S.environment = this.roomEnv; S.environmentIntensity = 0.45;
    this.hdriBase = hdriBase; this.envs = {};

    // sky dome
    this.skyU = { top: { value: new THREE.Color(0x4fa8ff) }, bot: { value: new THREE.Color(0xffd6ec) }, sun: { value: new THREE.Vector3(0.4, 0.5, 0.6).normalize() }, sunCol: { value: new THREE.Color(0xfff1d6) }, cloud: { value: new THREE.Color(0xffffff) }, time: { value: 0 } };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyU,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `uniform vec3 top; uniform vec3 bot; uniform vec3 sun; uniform vec3 sunCol; uniform vec3 cloud; uniform float time; varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*n(p); p*=2.03; a*=0.5; } return v; }
        void main(){ vec3 d=normalize(vDir); float y=d.y;
          vec3 col = mix(bot, top, pow(clamp(y*1.25+0.08,0.0,1.0), 0.75));
          if (y < 0.0) col = mix(bot, bot*0.92, clamp(-y*3.0,0.0,1.0));
          float s = max(dot(d, sun), 0.0);
          col += sunCol * (pow(s, 900.0)*2.5 + pow(s, 12.0)*0.25);
          // soft puffy clouds on a dome
          vec2 uv = d.xz / (y + 0.18) * 1.4 + vec2(time*0.004, 0.0);
          float c = fbm(uv*1.3);
          c = smoothstep(0.52, 0.78, c) * smoothstep(0.02, 0.22, y);
          vec3 cc = mix(cloud, bot, 0.18) + sunCol*0.08;
          col = mix(col, cc, c*0.85);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    sky.renderOrder = -10; sky.frustumCulled = false; S.add(sky); this.sky = sky;

    // lights
    this.hemi = new THREE.HemisphereLight(0xdff3ff, 0xffc0dd, 0.85); S.add(this.hemi);
    // The crown's glow light lives in the scene for good and is dimmed to 0 on rounds without a
    // crown. Adding or removing a light changes every lit shader, so three.js recompiles them all,
    // and Safari stalls for a long moment (or drops the WebGL context) each time.
    this.crownLight = new THREE.PointLight(0xffc04d, 0, 14, 2); S.add(this.crownLight);
    const sun = this.sun = new THREE.DirectionalLight(0xfff1d6, 2.3);
    sun.castShadow = true;
    const sm = quality === 'low' ? 1024 : 2048;
    sun.shadow.mapSize.set(sm, sm); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
    const sc = sun.shadow.camera; sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 140;
    S.add(sun); S.add(sun.target);
    this.sunDir = new THREE.Vector3(0.42, 0.82, -0.4).normalize();

    // goo sea
    const nm = TX.rippleNormal(); nm.repeat.set(60, 60);
    this.goo = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), worldMat({ color: 0xff5fa2, roughness: 0.28, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.15, normalMap: nm, normalScale: new THREE.Vector2(0.22, 0.22) }));
    this.goo.rotation.x = -Math.PI / 2; this.goo.position.y = -7; this.goo.receiveShadow = false;
    S.add(this.goo);
    S.fog = new THREE.Fog(0xffe0f0, 90, 420);

    this.round = new THREE.Group(); S.add(this.round);
    this.decor = new THREE.Group(); S.add(this.decor);
    this.chars = new Map(); this.eggMeshes = []; this.teamRings = new Map(); this.ringTpl = null;
    this.fx = new Particles(S);
    this.cam = [new THREE.PerspectiveCamera(60, 1, 0.1, 2000), new THREE.PerspectiveCamera(60, 1, 0.1, 2000)];
    this.views = [mkView(), mkView()];
    this.blobs = [];
    this.setupPost();
    addEventListener('resize', () => this.resize());
    // phones: turning the phone fires 'resize' before the new size is known (iOS), which left the
    // canvas at the old size, so the view looked zoomed into one part of the course. Check again
    // after the rotation settles, and every frame in render().
    addEventListener('orientationchange', () => { for (const ms of [120, 400, 900]) setTimeout(() => this.resize(), ms); });
    if (window.visualViewport) visualViewport.addEventListener('resize', () => this.resize());
    this.resize();
    this.clock = 0;
  }

  setupPost() {
    if (this.quality === 'low') { this.composer = null; return; }
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const c = this.composer = new EffectComposer(this.r, rt);
    this.renderPass = new RenderPass(this.scene, this.cam[0]); c.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.88); c.addPass(this.bloom);
    c.addPass(new OutputPass());
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.sizeW = w; this.sizeH = h;
    this.r.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
  }

  async setEnv(name) {
    if (!name) return;
    if (!this.envs[name]) {
      this.envs[name] = import(new URL(`${this.hdriBase}${name}.exr.js`, document.baseURI).href).then((m) => new EXRLoader().loadAsync(m.default)).then((tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        const env = this.pmrem.fromEquirectangular(tex).texture; tex.dispose(); return env;
      }).catch(() => null);
    }
    const env = await this.envs[name];
    if (env && this.envName === name) this.scene.environment = env;
  }

  applyTheme(th) {
    this.skyU.top.value.set(th.skyTop); this.skyU.bot.value.set(th.skyBot); this.skyU.sunCol.value.set(th.sun); this.skyU.cloud.value.set(th.cloud ?? 0xffffff);
    this.goo.material.color.set(th.goo);
    // a matte goo for dark stages: the glossy goo mirrors the bright sky at low angles and washes the view out
    this.goo.material.clearcoat = th.matteGoo ? 0.05 : 0.5; this.goo.material.roughness = th.matteGoo ? 0.6 : 0.28;
    this.scene.fog.color.set(th.fog);
    this.hemi.color.set(th.skyTop).lerp(new THREE.Color(0xffffff), 0.55); this.hemi.groundColor.set(th.goo).lerp(new THREE.Color(0xffffff), 0.4);
    this.sun.color.set(th.sun);
    this.envName = th.env; this.setEnv(th.env);
  }

  // ---------- course ----------
  clearRound() {
    const kill = (o) => o.traverse((m) => {
      if (m.isMesh || m.isInstancedMesh) {
        if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
        // gate banners: a fresh 1024x256 label texture every round, never freed (GPU memory crept up show after show)
        if (m.userData.ownMat) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); }
        if (m.isInstancedMesh) m.dispose(); // its instanceMatrix/instanceColor GPU buffers (Hex Drop layers) are only freed this way
      }
    });
    kill(this.round); kill(this.decor);
    for (const { c, m } of this.colMeshes || []) if (c.glow) m.material.dispose();
    if (this.mats && this.mats.conv && this.mats.conv.map) this.mats.conv.map.dispose();
    this.round.clear(); this.decor.clear();
    this.colMeshes = []; this.hexMeshes = []; this.anim = []; this.eggMeshes = []; this.teamRings = new Map(); this.ringTpl = null;
  }

  buildRound(R, W) {
    this.clearRound();
    this.R = R; this.W = W;
    const th = R.theme; this.applyTheme(th);
    this.goo.position.y = R.id === 'hex' ? -27 : -7;
    const mats = this.mats = makeMats(th);
    for (const c of W.cols) {
      if (c.look === 'hex') continue;
      const m = buildColMesh(c, mats, th);
      if (!m) continue;
      this.round.add(m);
      this.colMeshes.push({ c, m });
      // warning glow (blinking tiles): an own copy of the material so only this one lights up;
      // same material type, so no new shader program is compiled
      if (c.glow) { m.material = m.material.clone(); m.userData.glowC = new THREE.Color(c.glowCol ?? th.hazard); m.userData.baseC = m.material.color.clone(); }
      if (c.look === 'hammer' || c.pivot) {
        const arm = new THREE.Mesh(sharedGeo('cyl'), mats.metal); arm.castShadow = true; this.round.add(arm);
        this.anim.push({ type: 'arm', c, arm });
      }
    }
    if (R.tiles) this.buildHex(R, th);
    if (R.eggs) this.buildEggs(R);
    for (const d of R.decor) this.buildDecor(d, R, th, mats);
    if (R.crown) {
      const cr = makeCrown(0.75); cr.position.set(R.crown.x, R.crown.y, R.crown.z); this.decor.add(cr); this.crownMesh = cr;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.dotTex(), color: 0xffd36b, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(4.5); cr.add(glow);
      this.crownLight.position.copy(cr.position); this.crownLight.intensity = 40;
    } else { this.crownMesh = null; this.crownLight.intensity = 0; }
    this.buildScenery(R, th);
    this.warmUp();
  }

  // Egg Heist: the eggs, a flag behind each nest, and team-coloured rings for under each player
  buildEggs(R) {
    const geo = new THREE.SphereGeometry(1, 20, 14);
    const plain = new THREE.MeshPhysicalMaterial({ color: 0xfff1d6, roughness: 0.42, clearcoat: 0.4, sheen: 0.3 });
    const gold = new THREE.MeshPhysicalMaterial({ color: 0xffc23a, roughness: 0.22, metalness: 0.55, emissive: 0x5a3600, clearcoat: 1 });
    for (const e of R.eggs) {
      const m = new THREE.Mesh(geo, e.gold ? gold : plain);
      m.scale.set(0.3, 0.4, 0.3); m.castShadow = true; m.userData.ownMat = true;
      if (e.gold) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.dotTex(), color: 0xffd36b, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })); sp.scale.setScalar(5); m.add(sp); }
      this.round.add(m); this.eggMeshes.push({ e, m });
    }
    R.nests.forEach((n, k) => {
      const tint = new THREE.Color(SIDES[k].tint);
      const rim = new THREE.Mesh(colorAll(new THREE.TorusGeometry(n.r, 0.2, 10, 48), tint), this.mats.glossy);
      rim.rotation.x = Math.PI / 2; rim.position.set(n.x, 0.16, n.z); rim.castShadow = true; this.round.add(rim);
      const sx = Math.sign(n.x);
      const pole = new THREE.Mesh(colorAll(new THREE.CylinderGeometry(0.09, 0.09, 4.2, 10), new THREE.Color(0xffffff)), this.mats.glossy);
      pole.position.set(n.x + sx * (n.r + 0.4), 2.1, n.z); this.round.add(pole);
      const flag = new THREE.Mesh(colorAll(new THREE.BoxGeometry(0.06, 1.1, 1.7), tint), this.mats.glossy);
      flag.position.set(pole.position.x, 3.55, n.z + 0.9); this.round.add(flag); this.anim.push({ type: 'flag', o: flag, ph: k * 2 });
    });
    const ringGeo = new THREE.RingGeometry(0.62, 0.86, 32); ringGeo.rotateX(-Math.PI / 2);
    this.ringTpl = SIDES.map((sd) => { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: sd.tint, transparent: true, opacity: 0.9, depthWrite: false })); m.renderOrder = 3; m.visible = false; m.userData.ownMat = true; this.round.add(m); return m; });
  }
  updateEggs(W, t) {
    const nestIdx = [0, 0];
    for (const { e, m } of this.eggMeshes) {
      if (e.st === 1) {
        const p = W.players.find((q) => q.id === e.by);
        if (p) { m.position.set(p.x, p.y + 1.95 + Math.sin(t * 8) * 0.05, p.z); m.rotation.set(0, t * 2, Math.sin(t * 6) * 0.2); m.visible = !p.hidden; continue; }
      }
      m.visible = true;
      if (e.st === 2 && e.side >= 0) {
        // a little pile in the nest, spiralling out
        const n = (this.R.nests || [])[e.side], i = nestIdx[e.side]++;
        if (n) { const a = i * 2.4, rr = 0.45 + 0.42 * Math.sqrt(i); m.position.set(n.x + Math.cos(a) * Math.min(rr, n.r - 0.5), 0.42 + (i > 12 ? 0.5 : 0), n.z + Math.sin(a) * Math.min(rr, n.r - 0.5)); m.rotation.set(0.25, a, 0); }
        continue;
      }
      m.position.set(e.x, 0.42 + Math.abs(Math.sin(t * 3 + e.i)) * 0.12, e.z); m.rotation.set(0, t * 1.2 + e.i, Math.sin(t * 2 + e.i) * 0.15);
    }
  }

  // Compile every shader the round can need while it is being set up, objects that start hidden
  // included. Otherwise they compile the first time they appear, mid-round, and Safari stalls.
  warmUp() {
    const r = this.r, prev = r.getRenderTarget(), hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try {
      // the composer's target (one view) and the canvas (split screen) need different programs
      if (this.composer) { r.setRenderTarget(this.composer.renderTarget1); r.compile(this.scene, this.cam[0]); }
      r.setRenderTarget(null); r.compile(this.scene, this.cam[0]);
    } catch (e) { console.warn('shader warm-up failed', e); }
    r.setRenderTarget(prev);
    for (const o of hidden) o.visible = false;
  }

  buildHex(R, th) {
    const layers = {};
    for (const c of R.tiles) (layers[c.layer] = layers[c.layer] || []).push(c);
    const geo = new THREE.CylinderGeometry(1.1, 1.06, 0.6, 6, 1); geo.rotateY(Math.PI / 6);
    const cols = [[0xffd23f, 0xff9f1c], [0x4cc9ff, 0x3a86ff], [0xff5fa2, 0xc77dff]];
    for (const k of Object.keys(layers)) {
      const list = layers[k];
      const mat = worldMat({ color: 0xffffff, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12, emissive: 0x000000 });
      const im = new THREE.InstancedMesh(geo, mat, list.length); im.userData.ownMat = true;
      im.castShadow = true; im.receiveShadow = true;
      const [a, b] = cols[k % 3].map((x) => new THREE.Color(x));
      list.forEach((c, i) => { c._hexI = i; c._base = a.clone().lerp(b, ((Math.round(c.x * 7 + c.z * 3) % 3) + 3) % 3 / 2.5); im.setColorAt(i, c._base); });
      this.round.add(im); this.hexMeshes.push({ im, list, top: list[0].baseY + 0.3, mat });
    }
  }

  buildDecor(d, R, th, mats) {
    if (d.type === 'arch') {
      const g = new THREE.Group(); g.position.set(d.x, d.y, d.z);
      const w = d.w / 2 + 0.6;
      for (const s of [-1, 1]) { const p = new THREE.Mesh(sharedGeo('rcyl'), mats.inflate); p.scale.set(0.7, 6, 0.7); p.position.set(s * w, 3, 0); p.castShadow = true; g.add(p); }
      const top = new THREE.Mesh(new THREE.TorusGeometry(w, 0.7, 16, 48, Math.PI), mats.inflate); top.position.y = 6; top.castShadow = true; g.add(top);
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 1.6), new THREE.MeshBasicMaterial({ map: TX.textLabel(d.label, { size: 92, w: 1024, h: 256, color: '#ffffff', stroke: '#ff3d6e' }), transparent: true, side: THREE.DoubleSide }));
      banner.userData.ownMat = true; // its label texture is made for this round: clearRound frees it
      banner.position.set(0, 6 + w - 0.2, -0.75); banner.rotation.y = Math.PI; g.add(banner);
      const b2 = banner.clone(); b2.position.z = 0.75; b2.rotation.y = 0; g.add(b2);
      this.decor.add(g);
    } else if (d.type === 'pivot') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1.4, 3, 3), mats.metal); m.rotation.x = Math.PI / 2; m.rotation.z = Math.PI; m.scale.set(1, d.len / 3.2, 1);
      m.position.set(d.x, d.y - 1.0, d.z); this.decor.add(m);
    } else if (d.type === 'gantry') {
      const g = new THREE.Group(); g.position.set(0, 0, d.z);
      for (const s of [-1, 1]) { const p = new THREE.Mesh(sharedGeo('rcyl'), mats.metal); p.scale.set(0.35, d.y + 8, 0.35); p.position.set(s * d.w, (d.y - 8) / 2 + 0.4, 0); p.castShadow = true; g.add(p); }
      const beam = new THREE.Mesh(sharedGeo('rbox'), mats.metal); beam.scale.set(d.w * 2 + 0.8, 0.6, 0.6); beam.position.y = d.y + 0.2; beam.castShadow = true; g.add(beam);
      this.decor.add(g);
    } else if (d.type === 'fan') {
      // Breezy Bridge: a big fan facing the bridge; it spins up and puffs air when it gusts
      const g = new THREE.Group(); g.position.set(d.x, d.y, d.z);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.22, 10, 36), mats.metal); ring.rotation.y = Math.PI / 2; g.add(ring);
      const rot = new THREE.Group(); g.add(rot);
      for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(sharedGeo('rbox'), mats.inflate); b.scale.set(0.12, 1.7, 0.55); b.position.y = 0.9;
        const arm = new THREE.Group(); arm.rotation.x = (k / 4) * Math.PI * 2; b.rotation.y = 0.5; arm.add(b); rot.add(arm);
      }
      g.traverse((o) => { o.castShadow = true; });
      this.decor.add(g); this.anim.push({ type: 'fan', o: rot, d, spin: 0, puff: 0 });
    } else if (d.type === 'balloons') {
      const rnd = mulberry(R.seed + 3);
      for (let i = 0; i < 16; i++) {
        let x, z;
        if (d.ring) { const a = rnd() * 6.28, rr = d.spread * (0.8 + rnd() * 0.9); x = Math.sin(a) * rr; z = Math.cos(a) * rr; }
        else { x = (rnd() < 0.5 ? -1 : 1) * (d.spread * 0.9 + rnd() * d.spread * 1.4); z = d.z0 + rnd() * (d.z1 - d.z0); }
        const col = COLORS[Math.floor(rnd() * COLORS.length)][1];
        const b = new THREE.Mesh(sharedGeo('balloon'), worldMat({ color: col, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.5 }));
        const s = 1.2 + rnd() * 1.8; b.scale.set(s, s * 1.15, s);
        b.position.set(x, 6 + rnd() * 16, z);
        this.decor.add(b); this.anim.push({ type: 'bob', o: b, y: b.position.y, ph: rnd() * 6 });
      }
    }
  }

  // far-away floating islands and big inflatables to make the world feel big
  buildScenery(R, th) {
    const rnd = mulberry(R.seed * 3 + 11);
    const cz = R.arena || R.id === 'summit' ? 0 : 50;
    const islandMat = worldMat({ color: new THREE.Color(th.floor2).lerp(new THREE.Color(0xffffff), 0.2), roughness: 0.6, clearcoat: 0.3 });
    const grassMat = worldMat({ color: new THREE.Color(th.accent).lerp(new THREE.Color(0xffffff), 0.35), roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(0xffffff) });
    const islandVC = worldMat({ vertexColors: true, roughness: 0.5 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.3, rr = 110 + rnd() * 120;
      const g = new THREE.Group(); g.position.set(Math.sin(a) * rr, -10 + rnd() * 30, cz + Math.cos(a) * rr);
      const s = 8 + rnd() * 16;
      // one merged, vertex-coloured mesh per island (was 5 draw calls each, 14 islands)
      const parts = [];
      const part = (geo, color, sx, sy, sz, x, y, z) => {
        const gg = geo.clone(); gg.scale(sx, sy, sz); gg.translate(x, y, z);
        const n = gg.attributes.position.count, cc = new Float32Array(n * 3), c = new THREE.Color(color);
        for (let v = 0; v < n; v++) { cc[v * 3] = c.r; cc[v * 3 + 1] = c.g; cc[v * 3 + 2] = c.b; }
        gg.setAttribute('color', new THREE.BufferAttribute(cc, 3)); parts.push(gg.index ? gg.toNonIndexed() : gg); if (gg.index) gg.dispose();
      };
      part(sharedGeo('island'), islandMat.color, s, s * 1.2, s, 0, 0, 0);
      part(sharedGeo('cap'), grassMat.color, s * 1.02, s * 0.35, s * 1.02, 0, 0.02 * s, 0);
      for (let k = 0; k < 3; k++) { const col = COLORS[Math.floor(rnd() * 12)][1]; const ts = s * (0.15 + rnd() * 0.12); part(sharedGeo('balloon'), col, ts, ts * 1.3, ts, (rnd() - 0.5) * s, s * 0.38 + ts, (rnd() - 0.5) * s); }
      for (const a of parts) for (const k of Object.keys(a.attributes)) if (!['position', 'normal', 'color'].includes(k)) a.deleteAttribute(k);
      const merged = mergeGeometries(parts); for (const a of parts) a.dispose();
      g.add(new THREE.Mesh(merged, islandVC));
      this.decor.add(g); this.anim.push({ type: 'bob', o: g, y: g.position.y, ph: rnd() * 6, amp: 1.5, sp: 0.3 });
    }
  }

  // ---------- your best-run ghost (a picture only: not a player) ----------
  setBest(p) {
    if (this.bestW) { this.scene.remove(this.bestW.root); this.bestW.dispose(); this.bestW = null; }
    this.bestP = p || null;
    if (p) { this.bestW = makeWobbler(p.color, p.hat, p.name); this.scene.add(this.bestW.root); this.bestW.root.visible = false; }
  }
  // ---------- players ----------
  syncPlayers(players, localIds) {
    const seen = new Set();
    for (const p of players) {
      seen.add(p.id);
      if (!this.chars.has(p.id)) {
        const w = makeWobbler(p.color, p.hat, p.name);
        this.scene.add(w.root); this.chars.set(p.id, w);
        const blob = new THREE.Mesh(sharedGeo('plane'), new THREE.MeshBasicMaterial({ map: TX.shadowTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
        blob.rotation.x = -Math.PI / 2; blob.renderOrder = 2; this.scene.add(blob); w.blob = blob;
      }
    }
    for (const [id, w] of this.chars) if (!seen.has(id)) { this.scene.remove(w.root); this.scene.remove(w.blob); w.dispose(); this.chars.delete(id); }
  }

  // ---------- per frame ----------
  update(dt, show, opts = {}) {
    this.clock += dt;
    const t = this.clock;
    this.skyU.time.value = t;
    this.goo.material.normalMap.offset.set(t * 0.01, t * 0.013);
    const W = show && show.world;
    if (W && this.R === show.R) {
      for (const { c, m } of this.colMeshes) {
        if (c.look === 'door') { animDoor(c, m, W.t, this.mats); continue; }
        if (c.kind === 'crumble') { // shakes once stepped on, drops away, pops back later
          const e = c.trig >= 0 ? W.t - c.trig : -1;
          if (e < 0) { m.visible = true; m.position.set(c.x, c.y, c.z); }
          else if (c.active) m.position.set(c.x + Math.sin(e * 55) * 0.05 * Math.min(1, e * 4), c.y, c.z + Math.cos(e * 47) * 0.04 * Math.min(1, e * 4));
          else { const f = Math.max(0, e - 0.75); m.visible = f < 1.3; m.position.set(c.x, c.y - 7 * f * f, c.z); }
        }
        if (c.moving || c.motion || c.look === 'seesaw') { m.position.set(c.x, c.y, c.z); m.rotation.set(c.rx, c.ry, c.rz, 'YXZ'); }
        if (c.hideAbove !== undefined) m.visible = c.y < c.hideAbove; // Barrel Roll: only the lower half of the barrel is drawn
        if (c.glow) {
          const k = c.glow(W.t);
          // steady glows pulse with their own glow() (Beat Bounce lights on the beat); the rest blink fast
          m.material.emissive.copy(m.userData.glowC).multiplyScalar(c.glowSteady ? k : k * (0.55 + 0.45 * Math.sin(W.t * 30)));
          if (c.glowTint) m.material.color.copy(m.userData.baseC).lerp(m.userData.glowC, Math.min(1, k) * c.glowTint);
        }
        if (c.look === 'conveyor' && c.conv) { // a belt that flipped direction since it was built
          if (m.userData.c0 === undefined) m.userData.c0 = Math.sign(c.conv[1]) || 0;
          const fl = m.userData.c0 && Math.sign(c.conv[1]) === -m.userData.c0 ? -1 : 1;
          if (m.scale.z !== fl) m.scale.z = fl;
        }
      }
      if (this.mats.conv) this.mats.conv.map.offset.y = -(W.t * 2.6) / 2;
      for (const a of this.anim) {
        if (a.type === 'fan') {
          const g = a.d.gust(W.t); a.spin += (0.6 + g * 14) * dt; a.o.rotation.x = a.spin;
          if (g > 0.4 && (a.puff -= dt) <= 0) { a.puff = 0.07; this.fx.puff(a.d.x + a.d.dir * (1 + Math.random() * 5), a.d.y - 1 + Math.random() * 2.4, a.d.z + (Math.random() - 0.5) * 5, 1, 0xe8f8ff, 1.2, 0.35, 0.3); }
        } else if (a.type === 'arm') {
          const piv = a.c.pivot; V.set(a.c.x, a.c.y, a.c.z); V2.set(piv.x, piv.y, piv.z);
          const len = V.distanceTo(V2); a.arm.position.copy(V).add(V2).multiplyScalar(0.5); a.arm.scale.set(0.22, len, 0.22);
          a.arm.quaternion.setFromUnitVectors(UP, V2.sub(V).normalize());
        }
      }
      const col = COL;
      for (const { im, list } of this.hexMeshes) {
        for (const c of list) {
          let y = c.y, shake = 0, sc = 1;
          if (c.trig >= 0) {
            const e = W.t - c.trig;
            if (e < 0.95) { shake = Math.sin(e * 60) * 0.05 * Math.min(1, e * 3); col.copy(c._base).lerp(WHITE, 0.45 + 0.3 * Math.sin(e * 25)); }
            else col.copy(c._base).lerp(WHITE, 0.3);
            if (!c.active) sc = 0.0001;
            im.setColorAt(c._hexI, col);
          }
          P.set(c.x + shake, y, c.z); S1.setScalar(sc);
          M4.compose(P, Q, S1); im.setMatrixAt(c._hexI, M4);
        }
        im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      if (this.eggMeshes.length) this.updateEggs(W, W.t);
      if (this.bestW) animateWobbler(this.bestW, this.bestP, dt, t, { celebrate: this.bestP.done, showTag: opts.tags !== false });
      for (const p of W.players) {
        const w = this.chars.get(p.id); if (!w) continue;
        if (this.ringTpl && p.side >= 0) {
          let ring = this.teamRings.get(p.id);
          if (!ring) { ring = this.ringTpl[p.side].clone(); this.round.add(ring); this.teamRings.set(p.id, ring); }
          const g = W.groundBelow(p.x, p.y + 0.3, p.z);
          ring.visible = w.root.visible && !p.hidden && g.y > -1e8 && p.y - g.y < 6;
          if (ring.visible) ring.position.set(p.x, g.y + 0.05, p.z);
        }
        animateWobbler(w, p, dt, t, { celebrate: (p.done && !(p.ghost && Math.hypot(p.vx, p.vz) > 1.5)) || (show.phase === 'over' && p.qualified), sad: show.phase === 'over' && !p.qualified && !p.done, showTag: opts.tags !== false, fx: this.fx });
        // blob shadow on whatever is below
        const g = W.groundBelow(p.x, p.y + 0.3, p.z);
        const vis = w.root.visible && !p.ghost && g.y > -1e8 && p.y - g.y < 12; // ghosts cast no shadow
        w.blob.visible = vis;
        if (vis) { const h = p.y - g.y; w.blob.position.set(p.x, g.y + 0.03, p.z); const s = 1.15 / (1 + h * 0.12); w.blob.scale.set(s, s, s); w.blob.material.opacity = Math.max(0.15, 0.9 - h * 0.08); }
      }
    }
    for (const a of this.anim) {
      if (a.type === 'bob') a.o.position.y = a.y + Math.sin(t * (a.sp || 0.8) + a.ph) * (a.amp || 0.6);
      else if (a.type === 'flag') a.o.rotation.y = Math.sin(t * 2.2 + a.ph) * 0.25;
    }
    if (this.crownMesh) { this.crownMesh.rotation.y = t * 1.2; this.crownMesh.position.y = this.R.crown.y + Math.sin(t * 2) * 0.15; }
    this.fx.update(dt);
  }

  // views: [{ x, y, z (focus), yaw, pitch, dist, fov, shake }]
  render(views) {
    if (innerWidth !== this.sizeW || innerHeight !== this.sizeH) this.resize();
    const w = innerWidth, h = innerHeight, r = this.r;
    const n = views.length;
    if (n === 1) {
      const cam = this.cam[0];
      placeCam(cam, views[0], w / h);
      this.placeSun(views[0]); this.fadeLayers(views[0]);
      if (this.composer) { this.renderPass.camera = cam; this.composer.render(); }
      else { r.setViewport(0, 0, w, h); r.setScissorTest(false); r.render(this.scene, cam); }
      return;
    }
    // split screen: side by side
    r.setScissorTest(true);
    for (let i = 0; i < n; i++) {
      const vw = Math.floor(w / n), vx = i * vw;
      const cam = this.cam[i];
      placeCam(cam, views[i], vw / h);
      this.placeSun(views[i]); this.fadeLayers(views[i]);
      r.setViewport(vx, 0, vw, h); r.setScissor(vx, 0, vw, h);
      r.render(this.scene, cam);
    }
    r.setScissorTest(false);
  }
  // hide floors above whoever this view follows (multi-layer rounds)
  fadeLayers(v) {
    // faces are 9 tiny meshes per Wobbler; past ~45 m they are a few pixels, so skip them
    if (this.bestW) { const p = this.bestW.root.position, dx = p.x - v.x, dy = p.y - v.y, dz = p.z - v.z, d2 = dx * dx + dy * dy + dz * dz; this.bestW.face.visible = d2 < 45 * 45; }
    for (const w of this.chars.values()) {
      const p = w.root.position, dx = p.x - v.x, dy = p.y - v.y, dz = p.z - v.z;
      w.face.visible = dx * dx + dy * dy + dz * dz < 45 * 45;
    }
    for (const h of this.hexMeshes || []) {
      const above = h.top > v.y + 2.5;
      h.mat.transparent = above; h.mat.opacity = above ? 0.12 : 1; h.mat.depthWrite = !above; h.im.castShadow = true;
    }
  }
  placeSun(v) {
    const s = this.sun;
    s.target.position.set(v.x, v.y, v.z + 6);
    s.position.copy(s.target.position).addScaledVector(this.sunDir, 60);
    this.skyU.sun.value.copy(this.sunDir);
  }
}

function mkView() { return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0.3, dist: 9, fov: 60, shake: 0 }; }
function placeCam(cam, v, aspect) {
  cam.aspect = aspect; cam.fov = aspect < 0.9 ? v.fov + 12 : v.fov; cam.updateProjectionMatrix();
  const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
  const sk = (v.shake || 0) * shakeScale();
  const sx = sk ? (Math.random() - 0.5) * sk : 0, sy = sk ? (Math.random() - 0.5) * sk : 0;
  cam.position.set(v.x - Math.sin(v.yaw) * v.dist * cp + sx, v.y + v.dist * sp + 1.2 + sy, v.z - Math.cos(v.yaw) * v.dist * cp);
  cam.lookAt(v.x, v.y + 1.3, v.z);
}

// ---------- materials & meshes ----------
const SG = {};
function sharedGeo(k) {
  if (SG[k]) return SG[k];
  let g;
  switch (k) {
    case 'cyl': g = new THREE.CylinderGeometry(1, 1, 1, 14); break;
    case 'rcyl': g = new THREE.CapsuleGeometry(1, 1, 6, 16); g.scale(1, 1 / 3, 1); break;
    case 'rbox': g = new RoundedBoxGeometry(1, 1, 1, 3, 0.2); break;
    case 'balloon': g = new THREE.SphereGeometry(1, 28, 20); break;
    case 'island': g = new THREE.ConeGeometry(1, 1.6, 9, 3); g.rotateX(Math.PI); g.translate(0, -0.8, 0); jiggle(g, 0.12); break;
    case 'cap': g = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); break;
    case 'plane': g = new THREE.PlaneGeometry(1, 1); break;
  }
  g.userData.shared = true; return SG[k] = g;
}
function jiggle(g, a) {
  const p = g.attributes.position; const r = mulberry(5);
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > -0.05) continue; p.setX(i, p.getX(i) * (1 + (r() - 0.5) * a)); p.setZ(i, p.getZ(i) * (1 + (r() - 0.5) * a)); }
  g.computeVertexNormals();
}
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function makeMats(th) {
  const phys = (o) => worldMat(Object.assign({ roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.35 }, o));
  const tile = TX.tileTex();
  const conv = TX.arrowTex().clone(); conv.needsUpdate = true;
  return {
    floor: phys({ map: tile, vertexColors: true }),
    finish: phys({ map: TX.checkerTex(), vertexColors: true, roughness: 0.35 }),
    stripe: phys({ map: TX.stripeTex('#ff3d6e', '#ffffff'), roughness: 0.3, clearcoat: 1, emissive: 0x330010, emissiveIntensity: 0.3 }),
    stripeHigh: phys({ map: TX.stripeTex('#7c5cff', '#ffe14d'), roughness: 0.3, clearcoat: 1, emissive: 0x1a0a40, emissiveIntensity: 0.3 }),
    pie: phys({ map: TX.pieTex(14), vertexColors: true, roughness: 0.4 }),
    rings: phys({ map: TX.ringTex(), vertexColors: true, roughness: 0.4 }),
    glossy: phys({ vertexColors: true, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }),
    bumper: phys({ color: 0xffffff, vertexColors: true, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.4 }),
    ball: phys({ map: TX.ballTex(), roughness: 0.2, clearcoat: 1 }),
    door: phys({ map: TX.doorTex(), vertexColors: true, roughness: 0.35, clearcoat: 0.8 }),
    doorX: phys({ map: TX.doorXTex(), vertexColors: true, roughness: 0.35, clearcoat: 0.8 }),
    glass: worldMat({ color: 0xbfe9ff, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, clearcoat: 1 }),
    conv: phys({ map: conv, vertexColors: true, roughness: 0.4 }),
    metal: phys({ color: 0xdfe3f2, metalness: 0.6, roughness: 0.25, clearcoat: 0.6 }),
    inflate: phys({ color: new THREE.Color(th.accent), roughness: 0.25, clearcoat: 1, sheen: 0.5, sheenColor: new THREE.Color(0xffffff) }),
    star: phys({ map: TX.starTex(), vertexColors: true, roughness: 0.3, clearcoat: 1 }),
    ice: phys({ map: tile, vertexColors: true, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, emissive: 0x2a6f9e, emissiveIntensity: 0.12 }),
    gooSurge: worldMat({ color: th.goo, emissive: th.goo, emissiveIntensity: 0.35, roughness: 0.15, transparent: true, opacity: 0.86 }),
    laser: worldMat({ color: 0xff2d55, emissive: 0xff2d55, emissiveIntensity: 2.2, roughness: 0.3 }),
    pad: phys({ color: 0x5ef2ff, emissive: 0x29d7ff, emissiveIntensity: 1.4, roughness: 0.2 }),
  };
}

// box-projected UVs (so textures tile evenly on any size) + vertex colors (top vs sides)
function projectUV(g, scale, top, side, bottomDark = 0.82) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2), col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    let u, v;
    if (ny >= nx && ny >= nz) { u = x; v = z; } else if (nx >= nz) { u = z; v = y; } else { u = x; v = y; }
    uv[i * 2] = u / scale; uv[i * 2 + 1] = v / scale;
    const c = n.getY(i) > 0.6 ? top : side;
    const k = n.getY(i) < -0.6 ? bottomDark : 1;
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function colorAll(g, c) {
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}

function buildColMesh(c, mats, th) {
  const C = (x) => new THREE.Color(x);
  const floorC = C(th.floor), floor2C = C(th.floor2), acc = C(th.accent), hz = C(th.hazard);
  const side = acc.clone().lerp(C(0xffffff), 0.15);
  let geo, mat;
  // round stepping stones / pads (cylinder colliders) get a round mesh; boxes a rounded box
  const rbox = (r = 0.22, seg = 3) => c.shape === 'cyl' ? new THREE.CylinderGeometry(c.r, c.r * 0.96, c.hy * 2, 40, 1) : new RoundedBoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2, seg, Math.min(r, c.hx, c.hy, c.hz) * 0.999);
  switch (c.look) {
    case 'floor': case 'bridge': case 'ramp': case 'step':
      geo = projectUV(rbox(0.3), 2.2, floorC, side); mat = mats.floor; break;
    case 'floor2': case 'step2':
      geo = projectUV(rbox(0.3), 2.2, floor2C, side); mat = mats.floor; break;
    case 'start':
      if (c.shape === 'cyl') { geo = colorAll(new THREE.CylinderGeometry(c.r, c.r, c.hy * 2, 64), floor2C); mat = mats.rings; }
      else { geo = projectUV(rbox(0.3), 2.2, floor2C, side); mat = mats.floor; }
      break;
    case 'finish':
      if (c.shape === 'cyl') { geo = colorAll(new THREE.CylinderGeometry(c.r, c.r, c.hy * 2, 48), C(0xffffff)); mat = mats.rings; }
      else { geo = projectUV(rbox(0.3), 2.4, C(0xffffff), side); mat = mats.finish; }
      break;
    case 'disc': case 'arena':
      geo = colorAll(new THREE.CylinderGeometry(c.r, c.r * 0.98, c.hy * 2, 72), c.look === 'arena' ? floor2C : floorC); mat = c.look === 'arena' ? mats.rings : mats.pie; break;
    case 'hub': geo = colorAll(new THREE.CylinderGeometry(c.r, c.r, c.hy * 2, 32), acc); mat = mats.glossy; break;
    case 'tower': geo = projectUV(new THREE.CylinderGeometry(c.r, c.r * 1.1, c.hy * 2, 40, 8), 2, acc, acc.clone().lerp(C(0xffffff), 0.25)); mat = mats.star; break;
    case 'sweeper': case 'sweeperHigh': {
      geo = new RoundedBoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2, 3, Math.min(c.hy, c.hz) * 0.95);
      const uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 1.4, (p.getY(i) + p.getZ(i)) / 1.4);
      mat = c.look === 'sweeper' ? mats.stripe : mats.stripeHigh; break;
    }
    case 'bumper': {
      const g = new THREE.Group();
      const stem = new THREE.Mesh(colorAll(new THREE.CylinderGeometry(c.r * 0.7, c.r * 0.85, c.hy * 2, 24), C(0xffffff)), mats.glossy);
      const cap = new THREE.Mesh(colorAll(new THREE.SphereGeometry(c.r * 1.15, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), hz.clone().lerp(C(0xffffff), 0.1)), mats.bumper);
      cap.position.y = c.hy - 0.15; cap.scale.y = 0.75;
      const ring = new THREE.Mesh(colorAll(new THREE.TorusGeometry(c.r * 1.1, 0.12, 10, 32), C(0xffffff)), mats.glossy); ring.rotation.x = Math.PI / 2; ring.position.y = c.hy - 0.15;
      g.add(stem, cap, ring); g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
      g.position.set(c.x, c.y, c.z); return g;
    }
    case 'pusher': case 'puncher': case 'paddle': geo = projectUV(rbox(0.3), 1.5, hz.clone().lerp(C(0xffffff), 0.05), hz.clone().multiplyScalar(0.85)); mat = mats.star; break;
    case 'ball': geo = new THREE.SphereGeometry(c.r, 32, 20); mat = mats.ball; break;
    case 'door': {
      geo = new RoundedBoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2, 3, 0.18);
      const dc = th.door || [th.accent]; const col = C(dc[Math.abs(Math.round(c.x / 4)) % dc.length]); colorAll(geo, col);
      const uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / (c.hx * 2) + 0.5, p.getY(i) / (c.hy * 2) + 0.5);
      mat = mats.door; break;
    }
    case 'pillar': case 'lintel': geo = projectUV(rbox(0.22), 1.5, C(0xffffff), acc); mat = mats.glossy; break;
    case 'glass': geo = rbox(0.3); mat = mats.glass; break;
    case 'wall': geo = projectUV(rbox(0.4), 2, side, side); mat = mats.glossy; break;
    case 'seesaw': geo = projectUV(rbox(0.3), 2.2, floor2C, acc); mat = mats.floor; break;
    case 'mover': geo = projectUV(rbox(0.3), 2, C(0xffe27a), C(0xffb300)); mat = mats.star; break;
    case 'conveyor': {
      geo = projectUV(rbox(0.25), 2, C(0x9aa3c7), C(0x6b7290)); mat = mats.conv;
      // the arrows scroll the way the belt runs (sideways and forward belts too); a belt that
      // changes direction (Belt Bazaar) is mirrored while it runs the other way
      if (c.conv && (c.conv[0] || c.conv[1] > 0)) {
        const l = Math.hypot(c.conv[0], c.conv[1]), dx = c.conv[0] / l, dz = c.conv[1] / l;
        const uv = geo.attributes.uv, p = geo.attributes.position, n = geo.attributes.normal;
        for (let i = 0; i < uv.count; i++) if (n.getY(i) > 0.6) { const x = p.getX(i), z = p.getZ(i); uv.setXY(i, (x * -dz + z * dx) / 2, -(x * dx + z * dz) / 2); }
      }
      break;
    }
    case 'ice': geo = projectUV(rbox(0.3), 4.5, C(0xbfe9ff), C(0x6fc0f0)); mat = mats.ice; break;
    // logs lie along x; bands round the log show it rolling or spinning (hazard logs in hazard colours)
    case 'log': case 'logH': {
      geo = new THREE.CylinderGeometry(c.r, c.r, c.hx * 2, 32, 1);
      const a = c.look === 'log' ? C(0xc98a4b) : hz.clone().lerp(C(0xffffff), 0.05), b = c.look === 'log' ? C(0x8a5530) : C(0xffffff), cap = C(0xf2d29b);
      const p = geo.attributes.position, n = geo.attributes.normal, col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const k = Math.abs(n.getY(i)) > 0.6 ? cap : (Math.floor(((Math.atan2(p.getZ(i), p.getX(i)) + Math.PI) / (2 * Math.PI)) * 8) % 2 ? a : b);
        col[i * 3] = k.r; col[i * 3 + 1] = k.g; col[i * 3 + 2] = k.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.rotateZ(Math.PI / 2);
      mat = mats.glossy; break;
    }
    case 'gooSurge': geo = new THREE.BoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2); mat = mats.gooSurge; break;
    case 'slat': case 'slat2': geo = projectUV(rbox(0.12), 2.2, c.look === 'slat' ? floorC : floor2C, side); mat = mats.floor; break;
    case 'rope': geo = colorAll(new THREE.CylinderGeometry(0.11, 0.11, c.hy * 2, 10), C(0xf2d29b)); mat = mats.glossy; break;
    case 'moon': geo = colorAll(new THREE.CylinderGeometry(c.r, c.r * 0.7, c.hy * 2, 48), C(0xe8e4ff)); mat = mats.rings; break;
    case 'laser': geo = new THREE.BoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2); mat = mats.laser; break;
    case 'pop': case 'pop2': geo = projectUV(rbox(0.16), 2, c.look === 'pop' ? floorC : floor2C, acc); mat = mats.floor; break;
    case 'slot': geo = colorAll(new THREE.BoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2), C(0x2a2440)); mat = mats.glossy; break;
    case 'crumble': case 'crumble2':
      geo = projectUV(rbox(0.2), 2.2, (c.look === 'crumble' ? floorC : floor2C).clone().lerp(C(0xd9a066), 0.3), side); mat = mats.floor; break;
    case 'hammer': {
      geo = projectUV(new RoundedBoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2, 4, 0.45), 1.6, hz, hz.clone().multiplyScalar(0.9));
      mat = mats.star; break;
    }
    case 'pad': geo = new THREE.CylinderGeometry(c.r, c.r, c.hy * 2, 32); mat = mats.pad; break;
    case 'nest': geo = colorAll(new THREE.CylinderGeometry(c.r, c.r * 1.02, c.hy * 2, 48), C(c.tint).lerp(C(0xffffff), 0.35)); mat = mats.rings; break;
    default: geo = projectUV(rbox(), 2, floorC, side); mat = mats.floor;
  }
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = c.look !== 'glass'; m.receiveShadow = true;
  m.position.set(c.x, c.y, c.z); m.rotation.set(c.rx, c.ry, c.rz, 'YXZ');
  return m;
}

function animDoor(c, m, t, mats) {
  if (c.revealed && c.active && m.material !== mats.doorX) m.material = mats.doorX;
  if (!c.active) {
    const e = t - c.brokeAt;
    if (e > 1.6) { m.visible = false; return; }
    const d = c.hitDir || 1;
    m.position.set(c.x, c.y + Math.max(-1.6, 2.5 * e - 6 * e * e), c.z + d * e * 5);
    m.rotation.set(d * e * 3.5, 0, e * 1.2, 'YXZ');
    const s = Math.max(0.01, 1 - Math.max(0, e - 1) * 1.6); m.scale.setScalar(s);
  } else { m.visible = true; m.scale.setScalar(1); m.position.set(c.x, c.y, c.z); m.rotation.set(0, 0, 0); }
}

// ---------- particles: dust, confetti, splashes, stars ----------
class Particles {
  constructor(scene) {
    const N = 900;
    this.N = N; this.i = 0;
    const g = new THREE.PlaneGeometry(1, 1);
    this.conf = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), N);
    this.conf.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.conf.frustumCulled = false;
    this.data = []; for (let i = 0; i < N; i++) { this.data.push({ life: 0 }); this.conf.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(this.conf);
    const sg = new THREE.BufferGeometry();
    this.SN = 400; this.spos = new Float32Array(this.SN * 3); this.scol = new Float32Array(this.SN * 3); this.ssize = new Float32Array(this.SN);
    sg.setAttribute('position', new THREE.BufferAttribute(this.spos, 3)); sg.setAttribute('color', new THREE.BufferAttribute(this.scol, 3)); sg.setAttribute('size', new THREE.BufferAttribute(this.ssize, 1));
    this.sdata = []; for (let i = 0; i < this.SN; i++) this.sdata.push({ life: 0 });
    this.puffs = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: { map: { value: TX.dotTex() } }, transparent: true, depthWrite: false, vertexColors: true,
      vertexShader: `attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size * 300.0 / -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); if (t.a < 0.02) discard; gl_FragColor = vec4(vC, t.a*0.85); }`,
    }));
    this.puffs.frustumCulled = false; scene.add(this.puffs); this.si = 0;
    this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.E = new THREE.Euler(); this.P = new THREE.Vector3(); this.S = new THREE.Vector3();
  }
  confetti(x, y, z, n = 80, spread = 1) {
    const C = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const i = this.i = (this.i + 1) % this.N, d = this.data[i];
      Object.assign(d, { life: 2.5 + Math.random() * 1.5, x, y, z, vx: (Math.random() - 0.5) * 9 * spread, vy: 5 + Math.random() * 9, vz: (Math.random() - 0.5) * 9 * spread, rx: Math.random() * 6, ry: Math.random() * 6, sp: 4 + Math.random() * 10, s: 0.12 + Math.random() * 0.1 });
      C.set(COLORS[Math.floor(Math.random() * COLORS.length)][1]); this.conf.setColorAt(i, C);
    }
    this.conf.instanceColor.needsUpdate = true;
  }
  puff(x, y, z, n = 8, color = 0xffffff, speed = 2.5, size = 0.6, up = 1) {
    const C = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.si = (this.si + 1) % this.SN, d = this.sdata[i];
      const a = Math.random() * 6.28;
      Object.assign(d, { life: 0.5 + Math.random() * 0.4, max: 0.9, x, y, z, vx: Math.cos(a) * speed * (0.5 + Math.random()), vy: up * (1 + Math.random() * 2), vz: Math.sin(a) * speed * (0.5 + Math.random()), s: size * (0.6 + Math.random() * 0.6), c: C });
    }
  }
  update(dt) {
    const { M, Q, E, P, S } = this;
    for (let i = 0; i < this.N; i++) {
      const d = this.data[i];
      if (d.life <= 0) { S.setScalar(0); M.compose(P.set(0, -999, 0), Q, S); this.conf.setMatrixAt(i, M); continue; }
      d.life -= dt; d.vy -= 9 * dt; d.vx *= 1 - dt * 0.8; d.vz *= 1 - dt * 0.8; if (d.vy < -3) d.vy = -3;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.rx += d.sp * dt; d.ry += d.sp * 0.7 * dt;
      E.set(d.rx, d.ry, 0); Q.setFromEuler(E); S.set(d.s, d.s * 1.6, 1).multiplyScalar(Math.min(1, d.life));
      M.compose(P.set(d.x, d.y, d.z), Q, S); this.conf.setMatrixAt(i, M);
    }
    this.conf.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.SN; i++) {
      const d = this.sdata[i];
      if (d.life <= 0) { this.ssize[i] = 0; continue; }
      d.life -= dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.vx *= 1 - dt * 3; d.vz *= 1 - dt * 3; d.vy -= dt * 2;
      this.spos[i * 3] = d.x; this.spos[i * 3 + 1] = d.y; this.spos[i * 3 + 2] = d.z;
      this.scol[i * 3] = d.c.r; this.scol[i * 3 + 1] = d.c.g; this.scol[i * 3 + 2] = d.c.b;
      this.ssize[i] = d.s * (0.6 + (1 - d.life / d.max) * 0.8) * Math.min(1, d.life * 3);
    }
    const g = this.puffs.geometry; g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.attributes.size.needsUpdate = true;
  }
}
