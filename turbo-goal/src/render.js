// Scene, lighting, post-processing, split-screen cameras, ball, particles and trails.
import * as THREE from 'three';
import { shakeScale, flashScale } from '../../shared/feel.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { guardContext } from '../../shared/glguard.js';
import { buildArena, THEMES, TEAM_COLORS, netBulge } from './arenaview.js';
import { CarView, glowTex } from './cars.js';
import { GADGETS } from './game.js';

const isTouch = matchMedia('(pointer: coarse)').matches;

// renders every split-screen view into one frame so bloom runs once
class MultiViewPass extends Pass {
  constructor(scene, views) { super(); this.scene = scene; this.views = views; this.needsSwap = false; this.before = null; }
  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(readBuffer);
    renderer.clear();
    const W = readBuffer.width, H = readBuffer.height;
    for (const v of this.views) {
      if (!v.active) continue;
      const x = Math.round(v.rect[0] * W), y = Math.round((1 - v.rect[1] - v.rect[3]) * H), w = Math.round(v.rect[2] * W), h = Math.round(v.rect[3] * H);
      readBuffer.viewport.set(x, y, w, h);
      readBuffer.scissor.set(x, y, w, h);
      readBuffer.scissorTest = true;
      v.camera.aspect = w / h;
      v.camera.updateProjectionMatrix();
      if (this.before) this.before(v, h);
      renderer.setRenderTarget(readBuffer);
      renderer.render(this.scene, v.camera);
    }
    readBuffer.viewport.set(0, 0, W, H);
    readBuffer.scissor.set(0, 0, W, H);
    readBuffer.scissorTest = false;
  }
}

// ------------------------------------------------------------------ particles
const SPRITE_VS = `
  attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
  varying float vAlpha; varying vec3 vColor; uniform float uScale;
  void main(){ vAlpha = aAlpha; vColor = aColor; vec4 mv = modelViewMatrix * vec4(position,1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
const SPRITE_FS = `
  varying float vAlpha; varying vec3 vColor; uniform float uSoft;
  void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard;
    float a = (1.0 - smoothstep(uSoft, 1.0, r)) * vAlpha; gl_FragColor = vec4(vColor * a, a); }`;

export class Particles {
  constructor(max, additive) {
    this.max = max;
    this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 3); this.s = new Float32Array(max); this.a = new Float32Array(max);
    this.life = new Float32Array(max); this.age = new Float32Array(max); this.grow = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.s0 = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.c, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.uni = { uScale: { value: 400 }, uSoft: { value: additive ? 0.0 : 0.35 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uni, vertexShader: SPRITE_VS, fragmentShader: SPRITE_FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.CustomBlending,
    });
    if (!additive) { m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; }
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  emit(x, y, z, vx, vy, vz, col, size, life, o = {}) {
    let i = this.n;
    if (i >= this.max) { i = Math.floor(Math.random() * this.max); } else this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.c[i * 3] = col.r; this.c[i * 3 + 1] = col.g; this.c[i * 3 + 2] = col.b;
    this.s0[i] = size; this.s[i] = size; this.life[i] = life; this.age[i] = 0; this.a[i] = o.alpha ?? 1;
    this.grow[i] = o.grow ?? 0; this.grav[i] = o.grav ?? 0; this.drag[i] = o.drag ?? 1;
  }
  update(dt) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        n--;
        if (i !== n) this.copy(n, i);
        i--;
        continue;
      }
      const k = this.age[i] / this.life[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i * 3] *= dr; this.v[i * 3 + 1] = this.v[i * 3 + 1] * dr - this.grav[i] * dt; this.v[i * 3 + 2] *= dr;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      if (this.p[i * 3 + 1] < 0.05) { this.p[i * 3 + 1] = 0.05; this.v[i * 3 + 1] *= -0.3; }
      this.s[i] = this.s0[i] * (1 + this.grow[i] * k);
      this.a[i] = (1 - k) * (1 - k * 0.3);
    }
    this.n = n;
    this.geo.setDrawRange(0, n);
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha']) this.geo.attributes[k].needsUpdate = true;
  }
  copy(from, to) {
    for (let k = 0; k < 3; k++) { this.p[to * 3 + k] = this.p[from * 3 + k]; this.v[to * 3 + k] = this.v[from * 3 + k]; this.c[to * 3 + k] = this.c[from * 3 + k]; }
    this.s[to] = this.s[from]; this.s0[to] = this.s0[from]; this.a[to] = this.a[from]; this.life[to] = this.life[from]; this.age[to] = this.age[from];
    this.grow[to] = this.grow[from]; this.grav[to] = this.grav[from]; this.drag[to] = this.drag[from];
  }
}

// ribbon trail (supersonic streaks, ball trail)
class Ribbon {
  constructor(n, width, color) {
    this.n = n; this.w = width;
    this.pts = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 2 * 3);
    this.alpha = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 } },
      vertexShader: 'attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; varying float vA; void main(){ float a = vA * uOpacity; gl_FragColor = vec4(uColor * a * 1.6, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.on = 0;
  }
  push(p, side, active, dt) {
    this.on += ((active ? 1 : 0) - this.on) * Math.min(1, dt * 6);
    this.pts.unshift({ p: p.clone(), s: side.clone() });
    if (this.pts.length > this.n) this.pts.pop();
    const m = this.pts.length;
    for (let i = 0; i < this.n; i++) {
      const e = this.pts[Math.min(i, m - 1)];
      const f = 1 - i / (this.n - 1);
      const w = this.w * (0.3 + 0.7 * f);
      this.pos.set([e.p.x + e.s.x * w, e.p.y + e.s.y * w, e.p.z + e.s.z * w], i * 6);
      this.pos.set([e.p.x - e.s.x * w, e.p.y - e.s.y * w, e.p.z - e.s.z * w], i * 6 + 3);
      this.alpha[i * 2] = this.alpha[i * 2 + 1] = f * f * this.on * (i < m ? 1 : 0);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.mesh.visible = this.on > 0.01;
  }
  reset() { this.pts.length = 0; }
}

// ------------------------------------------------------------------ ball (soccer-style panels, glowing seams)
function ballMaterial() {
  const dirs = [];
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const p = ico.attributes.position;
  const seen = [];
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    if (!seen.some((s) => s.distanceTo(v) < 1e-3)) seen.push(v);
  }
  dirs.push(...seen); // 12 pentagon centres
  for (let i = 0; i < p.count; i += 3) {
    const c = new THREE.Vector3().fromBufferAttribute(p, i).add(new THREE.Vector3().fromBufferAttribute(p, i + 1)).add(new THREE.Vector3().fromBufferAttribute(p, i + 2)).normalize();
    dirs.push(c); // 20 hexagon centres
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

// ------------------------------------------------------------------ main view
export class View {
  constructor(container, quality) {
    this.quality = quality;
    const hi = quality === 'high', lo = quality === 'low';
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, hi ? 2 : lo ? 1 : 1.25)); // Balanced: 1.25 keeps Retina Macs at a steady 60
    r.shadowMap.enabled = !lo;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    container.appendChild(r.domElement);
    this.renderer = r;
    // if Safari drops the WebGL context, three.js rebuilds on restore; env maps made by
    // PMREM live in render targets, so make them again
    guardContext(r.domElement, { onRestore: () => this.rebuildEnv() });
    this.scene = new THREE.Scene();
    this.pmrem = new THREE.PMREMGenerator(r);
    this.studio = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.studio;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = !lo;
    this.sun.shadow.mapSize.set(hi ? 4096 : 2048, hi ? 4096 : 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    this.views = [];
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: lo ? 0 : 4 });
    this.composer = new EffectComposer(r, rt);
    this.mvp = new MultiViewPass(this.scene, this.views);
    this.composer.addPass(this.mvp);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.5, 1.15);
    // Safety net: bloom's blur spreads a single NaN/Inf pixel over the whole frame, which turns the
    // match screen black. Drop bad pixels at the bloom's input (isnan survives ANGLE-Metal; checked
    // on an M2 with a deliberately NaN shader: 1035 bad pixels stayed 1035 instead of the whole frame).
    {
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv );\n if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.0);\n texel = min(texel, vec4(64.0));');
    }
    this.bloom.enabled = !lo;
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.mvp.before = (v, h) => {
      this.sparks.uni.uScale.value = h * 0.9;
      this.smoke.uni.uScale.value = h * 0.9;
      this.confetti.uni.uScale.value = h * 0.9;
      for (const cv of this.carViews) if (cv.label) cv.label.visible = cv.car !== v.carIndex && cv.alive;
    };

    this.sparks = new Particles(lo ? 1500 : 4000, true);
    this.smoke = new Particles(lo ? 800 : 2000, false);
    this.scene.add(this.smoke.points, this.sparks.points);

    // ball
    const bm = ballMaterial();
    this.ballUni = bm.uni;
    this.ballMat = bm.m;
    this.ballGeo = new THREE.SphereGeometry(1, 64, 48);
    this.ballMeshes = [];
    this.ballHolders = []; // squash-and-stretch frame around each ball
    this.ballSquash = [];
    this.ballShadows = [];
    this.ballTrails = [];

    this.confetti = new Particles(lo ? 500 : 1500, false);
    this.confetti.uni.uSoft.value = 0.9;
    this.scene.add(this.confetti.points);
    this.anims = [];
    this.flash(0, 0, 0, 0xffffff, 0, 0); // build the flash-light pool before the first shader compile
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 48);
    this.shockGeo = new THREE.SphereGeometry(1, 32, 16);
    this.debrisWheel = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 16); this.debrisWheel.rotateZ(Math.PI / 2);
    this.debrisPanel = new THREE.BoxGeometry(0.7, 0.08, 0.5);
    this.debrisTire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
    this.debrisDark = new THREE.MeshStandardMaterial({ color: 0x22252c, roughness: 0.6, metalness: 0.5 });
    // tyre marks on the pitch (ring buffer of small dark quads)
    const skidGeo = new THREE.PlaneGeometry(0.28, 0.5); skidGeo.rotateX(-Math.PI / 2);
    this.skids = new THREE.InstancedMesh(skidGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }), lo ? 600 : 2400);
    this.skids.frustumCulled = false;
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skids.count; i++) this.skids.setMatrixAt(i, hide);
    this.skidI = 0;
    this.scene.add(this.skids);
    this.carViews = [];
    this.shake = 0;
    this.time = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
  }

  async setArena(arena) {
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skids.count; i++) this.skids.setMatrixAt(i, hide);
    this.skids.instanceMatrix.needsUpdate = true;
    if (this.arenaGroup) { this.scene.remove(this.arenaGroup); disposeTree(this.arenaGroup); }
    const theme = THEMES[arena.theme] || THEMES.sunset;
    this.theme = theme;
    const built = buildArena(arena, theme, this.quality === 'low');
    this.arenaView = built;
    this.arenaGroup = built.group;
    this.scene.add(built.group);
    this.arena = arena;
    this.renderer.toneMappingExposure = theme.exposure;
    this.hemi.color.setHex(theme.hemi[0]); this.hemi.groundColor.setHex(theme.hemi[1]); this.hemi.intensity = theme.hemi[2];
    this.sun.color.setHex(theme.sun); this.sun.intensity = theme.sunI;
    this.sun.position.set(...theme.sunDir).normalize().multiplyScalar(120);
    const sc = this.sun.shadow.camera;
    const ext = Math.max(arena.hx, arena.hz) + 12;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 10; sc.far = 300;
    sc.updateProjectionMatrix();
    this.scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar);
    this.bloom.strength = theme.bloom;
    this.scene.environmentIntensity = theme.envI;
    if (this.skyDome) { this.scene.remove(this.skyDome); this.skyDome.geometry.dispose(); this.skyDome.material.dispose(); this.skyDome = null; }
    if (theme.bg === 'night') this.setNightSky();
    else { this.scene.background = new THREE.Color(theme.fog); this.skyDome = makeSkyDome(theme); this.scene.add(this.skyDome); }
    try {
      const env = await loadHDRI(this.pmrem, theme.hdri);
      if (this.theme !== theme) return;
      this.scene.environment = env.env;
      await this.warmUp();

    } catch (e) { console.warn('HDRI failed', e); }
  }

  // Compile the arena's and cars' shaders while the loading screen is still up. A new arena's
  // materials otherwise compile on the first frame of kickoff (about 11 programs), which Safari
  // turns into a long freeze right as the match starts.
  async warmUp() {
    const r = this.renderer, prev = r.getRenderTarget();
    try {
      r.setRenderTarget(this.composer.renderTarget1); // programs for a render target differ from canvas ones
      const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
      if (r.compileAsync) await r.compileAsync(this.scene, cam); else r.compile(this.scene, cam);
    } catch (e) { console.warn('shader warm-up failed', e); }
    r.setRenderTarget(prev);
  }

  rebuildEnv() {
    this.studio = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.studio;
    for (const k in hdriCache) delete hdriCache[k];
    const theme = this.theme;
    if (!theme) return;
    if (theme.bg === 'night' && this.scene.background) this.scene.background.needsUpdate = true;
    loadHDRI(this.pmrem, theme.hdri).then((env) => { if (this.theme === theme) this.scene.environment = env.env; }).catch((e) => console.warn('HDRI failed', e));
  }

  setNightSky() {
    const c = document.createElement('canvas');
    c.width = 2048; c.height = 1024;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 1024);
    gr.addColorStop(0, '#02010a'); gr.addColorStop(0.45, '#0d0830'); gr.addColorStop(0.55, '#2a0f45'); gr.addColorStop(1, '#05030f');
    g.fillStyle = gr; g.fillRect(0, 0, 2048, 1024);
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.8})`;
      const s = Math.random() < 0.05 ? 2 : 1;
      g.fillRect(Math.random() * 2048, Math.random() * 480, s, s);
    }
    const t = new THREE.CanvasTexture(c);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = t;
    this.scene.backgroundBlurriness = 0;
  }

  setCars(cars) {
    // free the old cars' GPU buffers and name-tag textures (they leaked every match before)
    for (const cv of this.carViews) {
      this.scene.remove(cv.view.group); disposeTree(cv.view.group, false);
      if (cv.label) { this.scene.remove(cv.label); disposeTree(cv.label); }
      for (const t of cv.trails) { this.scene.remove(t.mesh); disposeTree(t.mesh, false); }
    }
    this.carViews = cars.map((c, i) => {
      const view = new CarView(c.body || 0, TEAM_COLORS[c.team], c.paint);
      this.scene.add(view.group);
      const label = makeLabel(c.name, c.team, c.bot);
      this.scene.add(label);
      const trails = [new Ribbon(22, 0.18, TEAM_COLORS[c.team].getHex()), new Ribbon(22, 0.18, TEAM_COLORS[c.team].getHex())];
      for (const t of trails) this.scene.add(t.mesh);
      return { view, label, trails, car: i, team: c.team, alive: true, smokeT: 0 };
    });
  }

  setBalls(n) {
    while (this.ballMeshes.length < n) {
      const m = new THREE.Mesh(this.ballGeo, this.ballMat);
      m.castShadow = true;
      const h = new THREE.Group();
      h.add(m);
      this.scene.add(h);
      this.ballMeshes.push(m);
      this.ballHolders.push(h);
      this.ballSquash.push({ amp: 0, t: 9, axis: new THREE.Vector3(0, 1, 0) });
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex(), color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false }));
      sh.rotation.x = -Math.PI / 2;
      this.scene.add(sh);
      this.ballShadows.push(sh);
      const tr = new Ribbon(26, 0.9, 0xffffff);
      this.scene.add(tr.mesh);
      this.ballTrails.push(tr);
    }
    this.ballMeshes.forEach((m, i) => { m.visible = i < n; this.ballShadows[i].visible = i < n; this.ballTrails[i].mesh.visible = i < n; });
  }

  // state: { cars:[{pos,quat,vel,boosting,supersonic,alive,grounded,steer,team}], balls:[{pos,quat,r,vel,team}], pads:[t...] }
  draw(state, dt) {
    this.time += dt;
    const t = this.time;
    state.cars.forEach((c, i) => {
      const cv = this.carViews[i];
      if (!cv) return;
      cv.alive = c.alive;
      cv.view.group.visible = c.alive;
      if (!c.alive) { cv.wasAlive = false; for (const tr of cv.trails) { tr.reset(); tr.mesh.visible = false; } return; }
      if (cv.wasAlive === false) { cv.view.spawn(); this.ring(c.pos.x, 0.1, c.pos.z, TEAM_COLORS[c.team], 5, 0.6, _upV); for (let k = 0; k < 30; k++) this.sparks.emit(c.pos.x + rand(1.2), 0.3, c.pos.z + rand(1.2), 0, 4 + Math.random() * 8, 0, TEAM_COLORS[c.team], 0.4, 0.6, { drag: 2 }); }
      cv.wasAlive = true;
      const fwd = _f.set(0, 0, 1).applyQuaternion(c.quat);
      const fwdSpeed = c.vel.dot(fwd);
      cv.view.update(dt, { pos: c.pos, quat: c.quat, vel: c.vel, steer: c.steer, boosting: c.boosting, grounded: c.grounded, fwdSpeed }, t);
      this.carFx(cv, c, fwd, dt);
      cv.label.position.copy(c.pos).y += 2.2;
      // supersonic streaks from the rear corners
      const up = _u.set(0, 1, 0).applyQuaternion(c.quat);
      const right = _r.set(-1, 0, 0).applyQuaternion(c.quat);
      for (let k = 0; k < 2; k++) {
        const p = _p.copy(c.pos).addScaledVector(fwd, -1.3).addScaledVector(right, k ? 0.75 : -0.75).addScaledVector(up, -0.1);
        cv.trails[k].push(p, up, c.supersonic, dt);
      }
      // boost particles
      if (c.boosting) {
        const back = _p.copy(c.pos).addScaledVector(fwd, -1.55).addScaledVector(up, -0.22);
        const col = TEAM_COLORS[c.team];
        for (let k = 0; k < 2; k++) {
          this.sparks.emit(back.x + rand(0.3), back.y + rand(0.2), back.z + rand(0.3), c.vel.x * 0.6 - fwd.x * 12 + rand(3), c.vel.y * 0.6 - fwd.y * 12 + rand(3), c.vel.z * 0.6 - fwd.z * 12 + rand(3), col, 0.55, 0.28, { grow: -0.6, drag: 3 });
        }
        if ((cv.smokeT -= dt) < 0) {
          cv.smokeT = 0.03;
          this.smoke.emit(back.x, back.y, back.z, c.vel.x * 0.3 - fwd.x * 4 + rand(1), c.vel.y * 0.3 + 0.3, c.vel.z * 0.3 - fwd.z * 4 + rand(1), _smokeC, 0.6, 0.7, { grow: 2.2, drag: 2, alpha: 0.22 });
        }
      }
      // powerslide / landing dust on turf/ice
      if (c.grounded && c.slide && Math.abs(c.vel.length()) > 8 && Math.random() < 0.5) {
        this.smoke.emit(c.pos.x + rand(1), c.pos.y - 0.4, c.pos.z + rand(1), rand(1), 0.6, rand(1), _dustC, 0.8, 0.8, { grow: 2, drag: 2, alpha: 0.35 });
      }
    });
    state.balls.forEach((b, i) => {
      const m = this.ballMeshes[i];
      if (!m) return;
      // squash along the hit/bounce direction, then a quick wobble back to round
      const sq = this.ballSquash[i], h = this.ballHolders[i];
      sq.t += dt;
      const w = sq.amp * Math.exp(-sq.t * 11) * Math.cos(sq.t * 34);
      h.position.copy(b.pos);
      if (Math.abs(w) > 0.004) {
        h.quaternion.setFromUnitVectors(_up0, sq.axis);
        h.scale.set(b.r * (1 + w * 0.5), b.r * (1 - w), b.r * (1 + w * 0.5));
        m.quaternion.copy(h.quaternion).invert().multiply(b.quat);
      } else {
        h.quaternion.identity();
        h.scale.setScalar(b.r);
        m.quaternion.copy(b.quat);
      }
      m.visible = !b.hidden;
      const sh = this.ballShadows[i];
      sh.position.set(b.pos.x, 0.04, b.pos.z);
      const hgt = Math.max(0, b.pos.y - b.r);
      sh.scale.setScalar(b.r * 2.6 * (1 + hgt * 0.03));
      sh.material.opacity = Math.max(0.08, 0.55 - hgt * 0.025);
      sh.visible = !b.hidden && Math.abs(b.pos.z) < this.arena.hz - 1;
      const sp = b.vel.length();
      const tc = b.team === 0 ? TEAM_COLORS[0] : b.team === 1 ? TEAM_COLORS[1] : _white;
      this.ballTrails[i].mat.uniforms.uColor.value.copy(tc);
      const camRight = _r.set(0, 1, 0);
      this.ballTrails[i].push(b.pos, camRight, sp > 28 && !b.hidden, dt);
      if (i === 0) {
        this.ballUni.uSeam.value.lerp(tc, Math.min(1, dt * 6));
        const heat = Math.max(0, Math.min(1, (sp - 25) / 30));
        this.ballUni.uGlow.value += (1.1 + heat * 2.5 - this.ballUni.uGlow.value) * Math.min(1, dt * 5);
        if (heat > 0.2 && !b.hidden && Math.random() < heat) this.sparks.emit(b.pos.x + rand(b.r * 0.6), b.pos.y + rand(b.r * 0.6), b.pos.z + rand(b.r * 0.6), -b.vel.x * 0.1 + rand(1), -b.vel.y * 0.1 + rand(1), -b.vel.z * 0.1 + rand(1), tc, 0.9, 0.35, { grow: -0.5, drag: 2 });
      }
    });
    this.drawGadgets(state, t, dt);
    if (this.arenaView) {
      this.arenaView.pads.update(t, state.pads);
      this.arenaView.stands.uni.uTime.value = t;
      this.arenaView.stands.update(t, dt);
      const u = this.arenaView.stands.uni.uCheer;
      u.value = Math.max(0, u.value - dt * 0.12);
    }
    this.sparks.update(dt);
    this.smoke.update(dt);
    this.confetti.update(dt);
    this.anims = this.anims.filter((a) => a(dt) !== false);
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  // per-car effects: landing dust, supersonic shockwave, powerslide sparks + skid marks, wall sparks
  carFx(cv, c, fwd, dt) {
    const sp = c.vel.length();
    if (c.grounded && cv.prevGrounded === false && (cv.prevVy || 0) < -6) {
      for (let k = 0; k < 18; k++) this.smoke.emit(c.pos.x + rand(1.2), c.pos.y - 0.4, c.pos.z + rand(1.2), rand(3), 0.8 + Math.random(), rand(3), _dustC, 0.9, 0.9, { grow: 2.2, drag: 2.5, alpha: 0.4 });
      if ((cv.prevVy || 0) < -12) this.ring(c.pos.x, c.pos.y - 0.5, c.pos.z, _white, 3.5, 0.35, _upV);
    }
    cv.prevGrounded = c.grounded; cv.prevVy = c.vel.y;
    if (c.supersonic && !cv.prevSS) {
      this.ring(c.pos.x, c.pos.y, c.pos.z, TEAM_COLORS[c.team], 4, 0.4, fwd.clone());
    }
    cv.prevSS = c.supersonic;
    const right = _r2.set(-1, 0, 0).applyQuaternion(c.quat);
    const lat = Math.abs(c.vel.dot(right));
    const up = _u.set(0, 1, 0).applyQuaternion(c.quat);
    // tyre marks + sparks when sliding
    if (c.grounded && (c.slide || lat > 7) && sp > 6) {
      for (const sx of [-0.8, 0.8]) {
        const w = _p.copy(c.pos).addScaledVector(fwd, -0.88).addScaledVector(right, sx).addScaledVector(up, -0.55);
        if (up.y > 0.95) this.skid(w.x, w.z, Math.atan2(c.vel.x, c.vel.z));
        if (Math.random() < 0.35) this.sparks.emit(w.x, w.y + 0.1, w.z, -c.vel.x * 0.2 + rand(2), 1.5 + Math.random() * 2, -c.vel.z * 0.2 + rand(2), _gold, 0.18, 0.3, { grav: 10, drag: 1 });
      }
    }
    // driving on walls throws sparks at high speed
    if (c.grounded && up.y < 0.6 && sp > 22 && Math.random() < 0.4) {
      const w = _p.copy(c.pos).addScaledVector(up, -0.5);
      this.sparks.emit(w.x, w.y, w.z, -c.vel.x * 0.15 + rand(2), -c.vel.y * 0.15 + rand(2), -c.vel.z * 0.15 + rand(2), _white, 0.16, 0.25, { grav: 8 });
    }
  }

  skid(x, z, yaw) {
    const m = this.skids;
    _m4.compose(_p2.set(x, 0.025, z), _q.setFromAxisAngle(_upV, yaw), _s.set(1, 1, 1));
    m.setMatrixAt(this.skidI, _m4);
    this.skidI = (this.skidI + 1) % m.count;
    m.instanceMatrix.needsUpdate = true;
  }

  // flat expanding ring aligned with a normal
  // Gadget Ball: floating gadget crystals on the pitch and a glow around cars that hold one
  drawGadgets(state, t, dt) {
    const G = state.gadgets;
    if (!G || !G.length) { if (this.gadgetGroup) this.gadgetGroup.visible = false; for (const cv of this.carViews) if (cv && cv.aura) cv.aura.visible = false; return; }
    const key = G.map((g) => g.x.toFixed(1) + ',' + g.z.toFixed(1)).join(';');
    if (this.gadgetKey !== key) {
      if (this.gadgetGroup) { this.scene.remove(this.gadgetGroup); disposeTree(this.gadgetGroup); }
      this.gadgetKey = key;
      this.gadgetGroup = new THREE.Group();
      this.gadgetItems = G.map((g) => {
        const grp = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.3, metalness: 0.2, flatShading: true });
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 0), mat);
        gem.castShadow = true;
        const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.8, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, wireframe: true, toneMapped: false }));
        const disc = new THREE.Mesh(new THREE.CircleGeometry(2.6, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06;
        grp.add(gem, shell, disc);
        grp.position.set(g.x, 0, g.z);
        this.gadgetGroup.add(grp);
        return { grp, gem, shell, disc, mat, kind: null };
      });
      this.scene.add(this.gadgetGroup);
    }
    this.gadgetGroup.visible = true;
    G.forEach((g, i) => {
      const it = this.gadgetItems[i];
      const on = !!g.kind;
      if (on && it.kind !== g.kind) {
        const col = GADGETS[g.kind].color;
        it.mat.color.setHex(col); it.mat.emissive.setHex(col); it.shell.material.color.setHex(col); it.disc.material.color.setHex(col);
        if (it.kind === '') { this.ring(g.x, 0.2, g.z, new THREE.Color(col), 4, 0.5, _upV); }
      }
      it.kind = on ? g.kind : '';
      it.gem.visible = it.shell.visible = on;
      it.disc.material.opacity = on ? 0.28 + Math.sin(t * 4 + i) * 0.08 : 0.06;
      it.gem.position.y = 1.7 + Math.sin(t * 2.2 + i) * 0.25;
      it.gem.rotation.y = t * 1.8 + i; it.gem.rotation.x = Math.sin(t + i) * 0.3;
      it.shell.position.y = it.gem.position.y; it.shell.rotation.y = -t * 0.7; it.shell.rotation.z = t * 0.4;
    });
    // car auras
    (state.powers || []).forEach((kind, i) => {
      const cv = this.carViews[i], c = state.cars[i];
      if (!cv || !c) return;
      if (!cv.aura) {
        cv.aura = new THREE.Mesh(new THREE.SphereGeometry(2.1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        this.scene.add(cv.aura);
      }
      const show = !!kind && kind !== 'shock' && c.alive;
      cv.aura.visible = show;
      if (show) {
        cv.aura.material.color.setHex(GADGETS[kind].color);
        cv.aura.position.copy(c.pos);
        cv.aura.scale.setScalar(1 + Math.sin(t * 9) * 0.06);
        cv.aura.material.opacity = 0.16 + Math.sin(t * 6) * 0.05;
      }
    });
  }

  ring(x, y, z, col, size, dur, normal) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, y, z);
    m.quaternion.setFromUnitVectors(_zV, normal.clone().normalize());
    this.scene.add(m);
    let t = 0;
    this.anims.push((dt) => {
      t += dt;
      const k = t / dur;
      if (k >= 1) { this.scene.remove(m); m.material.dispose(); return false; }
      m.scale.setScalar(0.3 + size * (1 - (1 - k) * (1 - k)));
      m.material.opacity = 0.9 * (1 - k);
      return true;
    });
  }

  cheer(side, amount) {
    if (!this.arenaView) return;
    if (amount > 1) this.arenaView.stands.party(side === 1 ? 0 : side === -1 ? 1 : -1);
    this.arenaView.stands.uni.uCheer.value = amount;
    this.arenaView.stands.uni.uCheerSide.value = side;
  }

  // ---------- effects
  // dust ring kicked up by a car jumping off or landing on the floor (pooled smoke particles)
  dustPuff(x, y, z, strength = 1) {
    if (y > 2.5) return; // only on the floor
    const n = Math.round(5 + 5 * Math.min(1, strength));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      const sp = 3 + Math.random() * 3 * strength;
      this.smoke.emit(x + Math.cos(a) * 0.8, 0.25, z + Math.sin(a) * 0.8, Math.cos(a) * sp, 0.6 + Math.random(), Math.sin(a) * sp, _dustC, 0.7, 0.55, { grow: 2.4, drag: 3, alpha: 0.3 });
    }
  }

  // a ball near (x,y,z) squashes along (nx,ny,nz): amount 0..1
  squashBall(x, y, z, nx, ny, nz, amount) {
    let best = -1, bd = 1e9;
    this.ballHolders.forEach((h, i) => { if (!h.children[0].visible) return; const d = h.position.distanceToSquared(_sqp.set(x, y, z)); if (d < bd) { bd = d; best = i; } });
    if (best < 0 || bd > 36) return;
    const sq = this.ballSquash[best];
    const a = Math.min(0.28, amount * 0.28);
    if (sq.t < 0.12 && sq.amp > a) return;
    sq.amp = a; sq.t = 0; sq.axis.set(nx, ny, nz);
    if (sq.axis.lengthSq() < 1e-6) sq.axis.set(0, 1, 0); else sq.axis.normalize();
  }

  hitFx(x, y, z, strength, team, nx = 0, ny = 1, nz = 0) {
    const col = team === 0 ? TEAM_COLORS[0] : team === 1 ? TEAM_COLORS[1] : _white;
    const n = Math.min(50, 8 + strength * 1.4);
    for (let i = 0; i < n; i++) {
      const s = 4 + strength * 0.45;
      this.sparks.emit(x, y, z, rand(s), rand(s) + 2, rand(s), Math.random() < 0.5 ? col : _white, 0.35, 0.35 + Math.random() * 0.3, { grav: 12, drag: 1.5 });
    }
    if (strength > 8) this.ring(x, y, z, col, 2 + strength * 0.12, 0.3, _p2.set(nx, ny, nz).lengthSq() > 0.1 ? _p2.clone() : _upV.clone());
    if (strength > 18) { this.shake = Math.max(this.shake, 0.3); this.flash(x, y, z, col, 80 + strength * 6, 0.25); }
  }
  padFx(x, z, big) {
    for (let i = 0; i < (big ? 50 : 12); i++) this.sparks.emit(x + rand(1), 0.6, z + rand(1), rand(3), 4 + Math.random() * 7, rand(3), _gold, big ? 0.5 : 0.35, 0.6, { grav: 6, drag: 2 });
    if (big) this.ring(x, 0.3, z, _gold, 4, 0.5, _upV);
  }
  goalFx(x, y, z, team) {
    const col = TEAM_COLORS[team];
    const A = this.arena;
    // the back net bulges where the ball went in
    const net = this.arenaView && this.arenaView.nets && this.arenaView.nets[z > 0 ? 1 : 0];
    if (net) this.anims.push(netBulge(net, x, Math.min(y, A.goalH - 1)));
    for (let i = 0; i < 700; i++) {
      const d = new THREE.Vector3(rand(1), Math.random(), rand(1)).normalize().multiplyScalar(10 + Math.random() * 38);
      this.sparks.emit(x, y, z, d.x, d.y, d.z, Math.random() < 0.7 ? col : _white, 0.7 + Math.random() * 0.7, 0.8 + Math.random() * 1.4, { grav: 8, drag: 1.2 });
    }
    for (let i = 0; i < 70; i++) this.smoke.emit(x + rand(3), y + rand(3), z + rand(3), rand(7), rand(6) + 3, rand(7), _smokeC, 3, 2.6, { grow: 2, drag: 1, alpha: 0.55 });
    this.shock(x, y, z, col, 16);
    this.ring(x, y, z, col, 22, 0.8, _zV.clone());
    this.ring(x, y, z, _white, 14, 0.5, _upV.clone());
    setTimeout(() => this.ring(x, y, z, col, 30, 1, _zV.clone()), 150);
    this.shake = 1.1;
    // pyro jets on the goal posts, fireworks over the stands, confetti rain
    const gz = Math.sign(z || 1) * A.hz;
    let t = 0;
    this.anims.push((dt) => {
      t += dt;
      if (t > 2.4) return false;
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
        this.sparks.emit(sx * (A.goalW + 0.3) + rand(0.2), A.goalH + 0.5, gz + rand(0.2), rand(1.2), 14 + Math.random() * 10, rand(1.2), Math.random() < 0.5 ? _fire : _gold, 0.9, 0.6, { grav: 4, drag: 1.5 });
      }
      return true;
    });
    for (let f = 0; f < 10; f++) setTimeout(() => this.firework(rand(A.hx + 10), 28 + Math.random() * 14, gz * (0.4 + Math.random() * 0.8), Math.random() < 0.6 ? col : _gold), 200 + f * 220);
    for (let i = 0; i < 500; i++) {
      this.confetti.emit(rand(A.hx), 24 + Math.random() * 6, gz * 0.5 + rand(A.hz * 0.5), rand(2), -1 - Math.random() * 2, rand(2), CONFETTI[i % CONFETTI.length], 0.35, 5 + Math.random() * 3, { drag: 0.6, grav: 0.4 });
    }
  }
  firework(x, y, z, col) {
    // rising rocket then burst
    let t = 0; const y0 = 10;
    const p = new THREE.Vector3(x, y0, z);
    this.anims.push((dt) => {
      t += dt;
      const k = Math.min(1, t / 0.6);
      p.y = y0 + (y - y0) * (1 - (1 - k) * (1 - k));
      this.sparks.emit(p.x, p.y, p.z, rand(0.5), -2, rand(0.5), _gold, 0.35, 0.4, {});
      if (k >= 1) {
        for (let i = 0; i < 140; i++) {
          const d = new THREE.Vector3(rand(1), rand(1), rand(1)).normalize().multiplyScalar(9 + Math.random() * 4);
          this.sparks.emit(p.x, p.y, p.z, d.x, d.y, d.z, Math.random() < 0.85 ? col : _white, 0.6, 1.2 + Math.random() * 0.6, { grav: 4, drag: 1.4 });
        }
        this.flash(p.x, p.y, p.z, col, 300, 0.4);
        return false;
      }
      return true;
    });
  }
  demoFx(x, y, z, team = -1, body = 0) {
    for (let i = 0; i < 200; i++) this.sparks.emit(x, y, z, rand(16), rand(10) + 6, rand(16), Math.random() < 0.5 ? _fire : _gold, 0.8, 0.6 + Math.random() * 0.7, { grav: 10, drag: 1.5 });
    for (let i = 0; i < 50; i++) this.smoke.emit(x + rand(1), y + rand(1), z + rand(1), rand(4), Math.random() * 5, rand(4), _darkSmoke, 2, 2.2, { grow: 2.5, drag: 1, alpha: 0.75 });
    this.shock(x, y, z, _fire, 7);
    this.ring(x, y, z, _fire, 9, 0.45, _upV.clone());
    this.shake = Math.max(this.shake, 0.55);
    // debris: wheels and body panels fly off, bounce and burn
    const pieces = [];
    const col = team >= 0 ? TEAM_COLORS[team] : _white;
    for (let i = 0; i < 4; i++) pieces.push(new THREE.Mesh(this.debrisWheel, this.debrisTire));
    const panelMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.4, metalness: 0.3 });
    for (let i = 0; i < 6; i++) pieces.push(new THREE.Mesh(this.debrisPanel, i % 2 ? panelMat : this.debrisDark));
    const st = pieces.map((m) => {
      m.position.set(x + rand(0.6), y + 0.3, z + rand(0.6));
      m.scale.setScalar(0.6 + Math.random() * 0.6);
      m.castShadow = true;
      this.scene.add(m);
      return { m, v: new THREE.Vector3(rand(10), 6 + Math.random() * 9, rand(10)), w: new THREE.Vector3(rand(12), rand(12), rand(12)) };
    });
    let t = 0;
    this.anims.push((dt) => {
      t += dt;
      for (const d of st) {
        d.v.y -= 16 * dt;
        d.m.position.addScaledVector(d.v, dt);
        if (d.m.position.y < 0.25) { d.m.position.y = 0.25; d.v.y *= -0.35; d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.6); }
        d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
        if (Math.random() < 0.25) this.smoke.emit(d.m.position.x, d.m.position.y, d.m.position.z, 0, 1, 0, _darkSmoke, 0.6, 0.8, { grow: 2, alpha: 0.5 });
        if (t > 2.2) d.m.scale.multiplyScalar(0.9);
      }
      if (t > 2.8) { for (const d of st) this.scene.remove(d.m); panelMat.dispose(); return false; }
      return true;
    });
  }
  // Hit and goal flashes are additive glow sprites, not lights. Every point light in the scene is
  // paid for on every lit pixel of every frame (and adding one rebuilds every shader), which
  // was a big part of the frame cost on Retina Macs.
  flash(x, y, z, col, power, dur) {
    power *= flashScale();
    if (!this.flashPool) {
      this.flashPool = [];
      for (let i = 0; i < 6; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
        sp.visible = false;
        sp.userData = { t: 1, dur: 1, size: 1 };
        this.scene.add(sp);
        this.flashPool.push(sp);
      }
      this.anims.push((dt) => {
        for (const sp of this.flashPool) {
          const u = sp.userData;
          if (!sp.visible) continue;
          u.t += dt;
          const k = u.t / u.dur;
          if (k >= 1) { sp.visible = false; continue; }
          sp.material.opacity = (1 - k) * (1 - k);
          sp.scale.setScalar(u.size * (0.7 + 0.5 * k));
        }
        return true; // the pool lives as long as the view
      });
    }
    if (power <= 0 || dur <= 0) return;
    // take a free sprite, or the one furthest through its fade
    let sp = this.flashPool.find((c) => !c.visible);
    if (!sp) sp = this.flashPool.reduce((a, c) => (c.userData.t / c.userData.dur > a.userData.t / a.userData.dur ? c : a));
    sp.position.set(x, y, z);
    sp.material.color.set(col).multiplyScalar(1.6);
    sp.userData.t = 0; sp.userData.dur = dur; sp.userData.size = Math.min(26, 5 + Math.sqrt(power) * 0.7);
    sp.scale.setScalar(sp.userData.size * 0.7);
    sp.material.opacity = 1;
    sp.visible = true;
  }


  shock(x, y, z, col, size = 14) {
    const m = new THREE.Mesh(this.shockGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.position.set(x, y, z);
    this.scene.add(m);
    this.flash(x, y + 1, z, col, 700, 0.8);
    let t = 0;
    this.anims.push((dt) => {
      t += dt;
      const k = t / 0.7;
      if (k >= 1) { this.scene.remove(m); m.material.dispose(); return false; }
      m.scale.setScalar(1 + (1 - (1 - k) * (1 - k)) * size);
      m.material.opacity = 0.6 * (1 - k);
      return true;
    });
  }

  showPodium(team) {
    this.hidePodium();
    const g = new THREE.Group();
    const col = TEAM_COLORS[team];
    const stone = new THREE.MeshPhysicalMaterial({ color: 0x1c2030, metalness: 0.6, roughness: 0.25, clearcoat: 1 });
    const rim = new THREE.MeshStandardMaterial({ color: 0, emissive: col, emissiveIntensity: 2.5 });
    const tiers = [[0, 2.4, 1.6], [-3.2, 1.6, 1.5], [3.2, 1.6, 1.5], [-6.2, 0.9, 1.4], [6.2, 0.9, 1.4]];
    for (const [x, h, r] of tiers) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, h, 40), stone);
      c.position.set(x, h / 2, 0); c.castShadow = true; c.receiveShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.01, 0.05, 8, 48), rim);
      ring.rotation.x = Math.PI / 2; ring.position.set(x, h, 0);
      g.add(c, ring);
    }
    const disc = new THREE.Mesh(new THREE.RingGeometry(9, 9.4, 64), new THREE.MeshBasicMaterial({ color: col, toneMapped: false, transparent: true, opacity: 0.8 }));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.03;
    g.add(disc);
    this.scene.add(g);
    this.podium = g;
    let t = 0;
    this.anims.push((dt) => {
      if (this.podium !== g) return false;
      t += dt;
      if (Math.random() < 0.5) this.confetti.emit(rand(10), 16, rand(6), rand(1), -1.5, rand(1), CONFETTI[Math.floor(Math.random() * CONFETTI.length)], 0.3, 6, { drag: 0.6 });
      if (t % 1.2 < dt) this.firework(rand(30), 22 + Math.random() * 8, rand(30), Math.random() < 0.6 ? col : _gold);
      return true;
    });
    this.cheer(team === 0 ? 1 : -1, 1.5);
  }
  hidePodium() { if (this.podium) { this.scene.remove(this.podium); disposeTree(this.podium); this.podium = null; } }

  render() { this.composer.render(); }
}

const _up0 = new THREE.Vector3(0, 1, 0), _sqp = new THREE.Vector3();
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _p = new THREE.Vector3(), _r2 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _s = new THREE.Vector3();
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _upV = new THREE.Vector3(0, 1, 0), _zV = new THREE.Vector3(0, 0, 1);
const CONFETTI = [0xff4d6d, 0xffd43b, 0x69db7c, 0x4dabf7, 0xda77f2, 0xffffff].map((h) => new THREE.Color(h));
const _white = new THREE.Color(0xffffff), _gold = new THREE.Color(0xffc24a), _fire = new THREE.Color(0xff6a1a);
const _smokeC = new THREE.Color(0x8c8c96), _dustC = new THREE.Color(0xb8b0a0), _darkSmoke = new THREE.Color(0x2a2a2e);
const rand = (s) => (Math.random() - 0.5) * 2 * s;

const hdriCache = {};
function loadHDRI(pmrem, name) {
  if (!hdriCache[name]) {
    hdriCache[name] = import(`../../vendor/hdri/${name}.exr.js`)
      .then((m) => new EXRLoader().loadAsync(m.default))
      .then((tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        return { tex, env: pmrem.fromEquirectangular(tex).texture };
      });
  }
  return hdriCache[name];
}

// procedural sky: gradient, soft sun and drifting clouds
function makeSkyDome(theme) {
  const k = theme.sky;
  const sd = new THREE.Vector3(...theme.sunDir).normalize();
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(k.top) }, uMid: { value: new THREE.Color(k.mid) }, uHor: { value: new THREE.Color(k.hor) },
      uSun: { value: new THREE.Color(k.sunCol) }, uSunDir: { value: sd }, uCloud: { value: k.clouds }, uCloudCol: { value: new THREE.Color(k.cloudCol) }, uTime: { value: 0 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform vec3 uTop, uMid, uHor, uSun, uSunDir, uCloudCol; uniform float uCloud, uTime; varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){ vec3 d = normalize(vDir); float y = d.y;
        vec3 c = mix(uHor, uMid, smoothstep(-0.02, 0.18, y)); c = mix(c, uTop, smoothstep(0.18, 0.75, y));
        float sd = max(dot(d, uSunDir), 0.0);
        c += uSun * (pow(clamp(sd, 0.0, 1.0), 600.0) * 3.0 + pow(clamp(sd, 0.0, 1.0), 12.0) * 0.35 + pow(clamp(sd, 0.0, 1.0), 3.0) * 0.12);
        if (y > 0.0) { vec2 uv = d.xz / (y + 0.12) * 1.6 + vec2(uTime * 0.01, 0.0);
          float cl = smoothstep(0.55 - uCloud * 0.25, 0.95, fbm(uv)); cl *= smoothstep(0.0, 0.25, y);
          vec3 cc = mix(uCloudCol, vec3(1.0), 0.4) * (0.75 + 0.35 * pow(clamp(sd, 0.0, 1.0), 4.0));
          c = mix(c, cc, cl * 0.85); }
        gl_FragColor = vec4(c * 0.85, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), m);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

function makeLabel(name, team, bot) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.font = '800 54px system-ui, sans-serif';
  const w = Math.min(500, g.measureText(name).width + 70);
  g.fillStyle = team === 0 ? 'rgba(20,90,200,0.85)' : 'rgba(220,100,10,0.85)';
  roundRect(g, 256 - w / 2, 22, w, 80, 40); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 256, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true, sizeAttenuation: false, opacity: bot ? 0.85 : 1 }));
  s.scale.set(0.13, 0.0325, 1);
  s.renderOrder = 10;
  return s;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// maps = false keeps textures, for objects whose textures are cached and shared (car glow sprites)
function disposeTree(o, maps = true) {
  o.traverse((n) => {
    if (n.geometry && !n.isSprite) n.geometry.dispose(); // sprites share one geometry
    if (n.material) { const ms = Array.isArray(n.material) ? n.material : [n.material]; for (const m of ms) { if (maps && m.map) m.map.dispose(); m.dispose(); } }
  });
}

// ------------------------------------------------------------------ camera rig
export class CamRig {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.1, 1200);
    this.pos = new THREE.Vector3(0, 10, -30);
    this.look = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, 1);
    this.ballCam = true;
    this.fov = 72;
    this.upS = new THREE.Vector3(0, 1, 0);
    this.lookYaw = 0; // look-around offset (touch drag / right stick), radians around the car's up
    this.yawS = 0;
  }
  follow(dt, car, ball, arena, shake) {
    if (!car) return;
    // "up" for the camera follows the surface when driving on walls
    const carUp = _u2.set(0, 1, 0).applyQuaternion(car.quat);
    const wantUp = car.grounded && carUp.y < 0.9 ? carUp : _wu;
    this.upS.lerp(wantUp, 1 - Math.exp(-dt * 4)).normalize();
    const up = this.upS;
    let want;
    if (this.ballCam && ball) {
      want = _p.copy(ball.pos).sub(car.pos);
      want.addScaledVector(up, -want.dot(up) * 0.75);
      if (want.lengthSq() < 4) want.copy(this.dir);
    } else {
      want = _p.copy(car.vel);
      const fwd = _vd.set(0, 0, 1).applyQuaternion(car.quat);
      // reversing keeps the camera behind the car's nose instead of spinning round to the tail
      if (want.lengthSq() < 9 || (car.grounded && want.dot(fwd) < 0)) want.copy(fwd);
      want.addScaledVector(up, -want.dot(up));
      if (want.lengthSq() < 1e-4) want.copy(this.dir);
    }
    want.normalize();
    this.dir.lerp(want, 1 - Math.exp(-dt * 6)).normalize(); // car cam swings round as quickly as ball cam (it lagged turns)
    // look-around: swing the view around the car, then ease back when let go
    this.yawS += (this.lookYaw - this.yawS) * (1 - Math.exp(-dt * (this.lookYaw ? 14 : 7)));
    if (Math.abs(this.yawS) < 1e-3) this.yawS = 0;
    const vdir = this.yawS ? _vd.copy(this.dir).applyAxisAngle(up, this.yawS) : this.dir;
    const dist = 10.5, height = 4.3;
    const target = _t.copy(car.pos).addScaledVector(vdir, -dist).addScaledVector(up, height);
    if (up.y > 0.95) target.y = Math.max(car.pos.y, 0.6) + height;
    // keep the camera inside the arena
    if (arena) {
      for (let i = 0; i < 8; i++) {
        const d = arena.field(target.x, target.y, target.z);
        if (d > 1) break;
        target.lerp(car.pos, 0.2);
      }
    }
    const k = 1 - Math.exp(-dt * 9);
    this.pos.lerp(target, k);
    const lookAt = _l.copy(car.pos).addScaledVector(vdir, 7).addScaledVector(up, 1.7);
    if (this.ballCam && ball && !this.yawS) lookAt.addScaledVector(up, Math.min(4, Math.max(0, _p.copy(ball.pos).sub(car.pos).dot(up)) * 0.18));
    this.look.lerp(lookAt, 1 - Math.exp(-dt * 14));
    this.camera.position.copy(this.pos);
    if (shake > 0) this.camera.position.add(new THREE.Vector3(rand(shake), rand(shake), rand(shake)).multiplyScalar(0.5 * shakeScale()));
    this.camera.up.copy(_wu).lerp(up, 0.65).normalize();
    this.camera.lookAt(this.look);
    const sp = car.vel.length();
    const fov = 72 + Math.max(0, sp - 20) * 0.5;
    this.fov += (fov - this.fov) * Math.min(1, dt * 3);
    this.camera.fov = this.fov;
  }
  // replay / spectator camera: low orbit following the ball
  cinematic(dt, ball, t, arena) {
    this.camera.up.set(0, 1, 0);
    const a = t * 0.25;
    const target = _t.set(ball.pos.x + Math.cos(a) * 18, Math.max(4, ball.pos.y * 0.6 + 5), ball.pos.z + Math.sin(a) * 18);
    if (arena) {
      target.x = Math.max(-arena.hx + 4, Math.min(arena.hx - 4, target.x));
      target.z = Math.max(-arena.hz + 4, Math.min(arena.hz - 4, target.z));
      target.y = Math.min(target.y, arena.hy * 2 - 4);
    }
    this.pos.lerp(target, 1 - Math.exp(-dt * 2.5));
    this.look.lerp(ball.pos, 1 - Math.exp(-dt * 6));
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    this.camera.fov = 60;
  }
  // instant replay: a fixed camera inside the pitch near the corner of the goal the ball went
  // into, on the far side from where the shot came from, turning to follow the ball and zooming in
  goalCam(dt, ball, arena, rp) {
    this.camera.up.set(0, 1, 0);
    if (!rp.cam) {
      const gz = Math.sign(rp.goalZ || ball.pos.z || 1), sx = ball.pos.x >= 0 ? -1 : 1;
      // out from the corner, so the curved wall by the goal never fills half the picture
      rp.cam = { x: sx * (arena.goalW + 1.5), y: 7, z: gz * (arena.hz - 22) };
      this.pos.set(rp.cam.x, rp.cam.y, rp.cam.z); this.look.copy(ball.pos);
    }
    this.pos.set(rp.cam.x, rp.cam.y, rp.cam.z);
    this.look.lerp(ball.pos, 1 - Math.exp(-dt * 10));
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    const d = this.pos.distanceTo(ball.pos);
    const fov = Math.max(34, Math.min(62, 2 * Math.atan(11 / Math.max(6, d)) * 57.3));
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * 5));
  }
  // match intro: sweep over the stadium and land behind your car
  intro(dt, arena, k, car) {
    this.camera.up.set(0, 1, 0);
    const e = k * k * (3 - 2 * k);
    const a = -2.2 + e * 2.6;
    const R = arena.hz * (1.25 - e * 0.55);
    const orbit = _t.set(Math.cos(a) * R * 0.8, arena.hy * (2.2 - e * 1.3), Math.sin(a) * R);
    const look = _l.set(0, 2, 0);
    if (car && k > 0.7) {
      const j = (k - 0.7) / 0.3, jj = j * j * (3 - 2 * j);
      const f = _p.set(0, 0, 1).applyQuaternion(car.quat).setY(0).normalize();
      const behind = _u2.copy(car.pos).addScaledVector(f, -10.5); behind.y = car.pos.y + 4.3;
      orbit.lerp(behind, jj);
      look.lerp(_p.copy(car.pos).addScaledVector(f, 7).setY(car.pos.y + 1.7), jj);
      this.dir.copy(f);
    }
    this.pos.copy(orbit); this.look.copy(look);
    this.camera.position.copy(orbit);
    this.camera.lookAt(look);
    this.camera.fov = 60 + e * 12;
    this.fov = this.camera.fov;
  }
  podium(dt, t) {
    this.camera.up.set(0, 1, 0);
    const a = t * 0.22;
    this.camera.position.set(Math.sin(a) * 15, 5.5, Math.cos(a) * 15);
    this.camera.lookAt(0, 2.6, 0);
    this.camera.fov = 50;
  }
  overview(dt, arena, t) {
    this.camera.up.set(0, 1, 0);
    const a = t * 0.06;
    const R = arena.hz * 0.95;
    this.camera.position.set(Math.cos(a) * R * 0.75, arena.hy * 1.1, Math.sin(a) * R);
    this.camera.lookAt(0, 2, 0);
    this.camera.fov = 62;
  }
}
const _t = new THREE.Vector3(), _l = new THREE.Vector3(), _u2 = new THREE.Vector3(), _wu = new THREE.Vector3(0, 1, 0), _vd = new THREE.Vector3();
export { isTouch };
