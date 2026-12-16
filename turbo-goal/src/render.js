// Scene, lighting, post-processing, split-screen cameras, ball, particles and trails.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { buildArena, THEMES, TEAM_COLORS } from './arenaview.js';
import { CarView, glowTex } from './cars.js';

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
    r.setPixelRatio(Math.min(window.devicePixelRatio, hi ? 2 : lo ? 1 : 1.5));
    r.shadowMap.enabled = !lo;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    container.appendChild(r.domElement);
    this.renderer = r;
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
    this.bloom.enabled = !lo;
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.mvp.before = (v, h) => {
      this.sparks.uni.uScale.value = h * 0.9;
      this.smoke.uni.uScale.value = h * 0.9;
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
    this.ballShadows = [];
    this.ballTrails = [];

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
    if (this.arenaGroup) { this.scene.remove(this.arenaGroup); disposeTree(this.arenaGroup); }
    const theme = THEMES[arena.theme] || THEMES.sunset;
    this.theme = theme;
    const built = buildArena(arena, theme);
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

    } catch (e) { console.warn('HDRI failed', e); }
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
    for (const cv of this.carViews) { this.scene.remove(cv.view.group); if (cv.label) this.scene.remove(cv.label); for (const t of cv.trails) this.scene.remove(t.mesh); }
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
      this.scene.add(m);
      this.ballMeshes.push(m);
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
      if (!c.alive) { for (const tr of cv.trails) { tr.reset(); tr.mesh.visible = false; } return; }
      const fwd = _f.set(0, 0, 1).applyQuaternion(c.quat);
      const fwdSpeed = c.vel.dot(fwd);
      cv.view.update(dt, { pos: c.pos, quat: c.quat, steer: c.steer, boosting: c.boosting, grounded: c.grounded, fwdSpeed }, t);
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
      m.position.copy(b.pos);
      m.quaternion.copy(b.quat);
      m.scale.setScalar(b.r);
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
      if (i === 0) this.ballUni.uSeam.value.lerp(tc, Math.min(1, dt * 6));
    });
    if (this.arenaView) {
      this.arenaView.pads.update(t, state.pads);
      this.arenaView.stands.uni.uTime.value = t;
      const u = this.arenaView.stands.uni.uCheer;
      u.value = Math.max(0, u.value - dt * 0.12);
    }
    this.sparks.update(dt);
    this.smoke.update(dt);
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  cheer(side, amount) {
    if (!this.arenaView) return;
    this.arenaView.stands.uni.uCheer.value = amount;
    this.arenaView.stands.uni.uCheerSide.value = side;
  }

  // ---------- effects
  hitFx(x, y, z, strength, team) {
    const col = team === 0 ? TEAM_COLORS[0] : team === 1 ? TEAM_COLORS[1] : _white;
    const n = Math.min(40, 6 + strength * 1.2);
    for (let i = 0; i < n; i++) {
      const s = 4 + strength * 0.4;
      this.sparks.emit(x, y, z, rand(s), rand(s) + 2, rand(s), Math.random() < 0.5 ? col : _white, 0.35, 0.35 + Math.random() * 0.3, { grav: 12, drag: 1.5 });
    }
    if (strength > 18) this.shake = Math.max(this.shake, 0.25);
  }
  padFx(x, z, big) {
    for (let i = 0; i < (big ? 40 : 10); i++) this.sparks.emit(x + rand(1), 0.6, z + rand(1), rand(3), 4 + Math.random() * 6, rand(3), _gold, big ? 0.5 : 0.35, 0.6, { grav: 6, drag: 2 });
  }
  goalFx(x, y, z, team) {
    const col = TEAM_COLORS[team];
    for (let i = 0; i < 500; i++) {
      const d = new THREE.Vector3(rand(1), Math.random(), rand(1)).normalize().multiplyScalar(10 + Math.random() * 30);
      this.sparks.emit(x, y, z, d.x, d.y, d.z, Math.random() < 0.7 ? col : _white, 0.7 + Math.random() * 0.6, 0.8 + Math.random() * 1.2, { grav: 8, drag: 1.2 });
    }
    for (let i = 0; i < 60; i++) this.smoke.emit(x + rand(3), y + rand(3), z + rand(3), rand(6), rand(6) + 3, rand(6), _smokeC, 3, 2.5, { grow: 2, drag: 1, alpha: 0.6 });
    this.shock(x, y, z, col);
    this.shake = 1;
  }
  demoFx(x, y, z) {
    for (let i = 0; i < 160; i++) this.sparks.emit(x, y, z, rand(14), rand(10) + 5, rand(14), Math.random() < 0.5 ? _fire : _gold, 0.8, 0.6 + Math.random() * 0.6, { grav: 10, drag: 1.5 });
    for (let i = 0; i < 40; i++) this.smoke.emit(x + rand(1), y + rand(1), z + rand(1), rand(4), Math.random() * 5, rand(4), _darkSmoke, 2, 2, { grow: 2.5, drag: 1, alpha: 0.75 });
    this.shock(x, y, z, _fire, 6);
    this.shake = Math.max(this.shake, 0.5);
  }
  shock(x, y, z, col, size = 14) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(x, y, z);
    this.scene.add(m);
    const L = new THREE.PointLight(col, 600, 60, 2);
    L.position.set(x, y + 1, z);
    this.scene.add(L);
    const start = this.time;
    const tick = () => {
      const k = (this.time - start) / 0.7;
      if (k >= 1) { this.scene.remove(m, L); m.geometry.dispose(); m.material.dispose(); return; }
      m.scale.setScalar(1 + k * size);
      m.material.opacity = 0.6 * (1 - k);
      L.intensity = 600 * (1 - k) * (1 - k);
      requestAnimationFrame(tick);
    };
    tick();
  }

  render() { this.composer.render(); }
}

const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _p = new THREE.Vector3();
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
        c += uSun * (pow(sd, 600.0) * 3.0 + pow(sd, 12.0) * 0.35 + pow(sd, 3.0) * 0.12);
        if (y > 0.0) { vec2 uv = d.xz / (y + 0.12) * 1.6 + vec2(uTime * 0.01, 0.0);
          float cl = smoothstep(0.55 - uCloud * 0.25, 0.95, fbm(uv)); cl *= smoothstep(0.0, 0.25, y);
          vec3 cc = mix(uCloudCol, vec3(1.0), 0.4) * (0.75 + 0.35 * pow(sd, 4.0));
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

function disposeTree(o) {
  o.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    if (n.material) { const ms = Array.isArray(n.material) ? n.material : [n.material]; for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); } }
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
      if (want.lengthSq() < 9) want.set(0, 0, 1).applyQuaternion(car.quat);
      want.addScaledVector(up, -want.dot(up));
      if (want.lengthSq() < 1e-4) want.copy(this.dir);
    }
    want.normalize();
    this.dir.lerp(want, this.ballCam ? 1 - Math.exp(-dt * 6) : 1 - Math.exp(-dt * 4)).normalize();
    const dist = 10.5, height = 4.3;
    const target = _t.copy(car.pos).addScaledVector(this.dir, -dist).addScaledVector(up, height);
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
    const lookAt = _l.copy(car.pos).addScaledVector(this.dir, 7).addScaledVector(up, 1.7);
    if (this.ballCam && ball) lookAt.addScaledVector(up, Math.min(4, Math.max(0, _p.copy(ball.pos).sub(car.pos).dot(up)) * 0.18));
    this.look.lerp(lookAt, 1 - Math.exp(-dt * 14));
    this.camera.position.copy(this.pos);
    if (shake > 0) this.camera.position.add(new THREE.Vector3(rand(shake), rand(shake), rand(shake)).multiplyScalar(0.5));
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
  overview(dt, arena, t) {
    this.camera.up.set(0, 1, 0);
    const a = t * 0.06;
    const R = arena.hz * 0.95;
    this.camera.position.set(Math.cos(a) * R * 0.75, arena.hy * 1.1, Math.sin(a) * R);
    this.camera.lookAt(0, 2, 0);
    this.camera.fov = 62;
  }
}
const _t = new THREE.Vector3(), _l = new THREE.Vector3(), _u2 = new THREE.Vector3(), _wu = new THREE.Vector3(0, 1, 0);
export { isTouch };
