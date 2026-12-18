// Everything you see: the arena, sky, characters, your gun, shots and particles.
import * as THREE from 'three';
import { guardContext } from '../../shared/glguard.js';
import { CELL, groundAt } from './maps.js';
import { WEAPONS } from './weapons.js';
import { shakeScale, flashScale } from '../../shared/feel.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { A, cloneModel, recolorTexture, pickSuit, pickAccent } from './assets.js';

export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const LOW = isTouch || (navigator.hardwareConcurrency || 8) <= 4;
export const QUALITY = ['low', 'medium', 'high'];
export function defaultQuality() { return localStorage.getItem('bf_quality') || (LOW ? 'low' : 'high'); }

// subtle film look: vignette + a touch of saturation and contrast
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vig: { value: 0.32 }, sat: { value: 1.12 }, hurt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vig; uniform float sat; uniform float hurt; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.299,0.587,0.114));
      c.rgb = mix(vec3(l), c.rgb, sat); c.rgb = (c.rgb - 0.5) * 1.04 + 0.5;
      vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.25, length(d * vec2(1.1, 1.0)));
      c.rgb *= mix(1.0 - vig, 1.0, v);
      c.rgb = mix(c.rgb, c.rgb * vec3(1.0, 0.55, 0.55) + vec3(0.12, 0.0, 0.0), hurt * (1.0 - v));
      gl_FragColor = c; }`,
};

export class Renderer {
  constructor(container) {
    this.r = new THREE.WebGLRenderer({ antialias: !LOW || devicePixelRatio < 2, powerPreference: 'high-performance' });
    this.r.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.5 : 2));
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 1.0;
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.autoClear = false;
    container.appendChild(this.r.domElement);
    this.canvas = this.r.domElement;
    guardContext(this.canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(80, 1, 0.05, 600);
    this.baseFov = 80;
    // gun drawn in its own pass so it never pokes through walls
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight('#ffffff', '#667788', 2.2));
    const vmSun = new THREE.DirectionalLight('#ffffff', 1.6); vmSun.position.set(1, 2, 1.5); this.vmScene.add(vmSun);

    this.tex = makeBlockTexture();
    this.avatars = new Map();
    this.tracers = [];
    this.nadeMeshes = new Map();
    this.booms = [];
    this.fx = [];
    this.shells = [];
    this.shake = 0;
    this.initParticles();
    // one light that flashes when you fire
    this.muzzleLight = new THREE.PointLight('#ffd9a0', 0, 9, 2);
    this.scene.add(this.muzzleLight);
    this.setQuality(defaultQuality());
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  setQuality(q) {
    this.quality = q;
    localStorage.setItem('bf_quality', q);
    this.r.setPixelRatio(Math.min(devicePixelRatio, q === 'low' ? 1.25 : q === 'medium' ? 1.5 : 2));
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    if (q !== 'low') {
      const c = new EffectComposer(this.r);
      c.addPass(new RenderPass(this.scene, this.camera));
      if (q === 'high') {
        const ao = new GTAOPass(this.scene, this.camera, innerWidth, innerHeight);
        ao.blendIntensity = 0.75;
        ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: 12 });
        c.addPass(ao);
        this.ao = ao;
      } else this.ao = null;
      const vm = new RenderPass(this.vmScene, this.vmCamera);
      vm.clear = false; vm.clearDepth = true;
      c.addPass(vm);
      this.vmPass = vm;
      this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.5, 0.82);
      c.addPass(this.bloom);
      c.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader);
      c.addPass(this.grade);
      c.addPass(q === 'high' ? new SMAAPass() : new FXAAPass());
      this.composer = c;
    }
    this.r.shadowMap.enabled = true;
    if (this.sun) this.sun.shadow.mapSize.set(q === 'low' ? 1024 : 2048, q === 'low' ? 1024 : 2048);
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h; this.vmCamera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- world
  buildWorld(map) {
    if (this.world) { this.scene.remove(this.world); disposeTree(this.world); }
    for (const a of this.avatars.values()) this.scene.remove(a.g);
    this.avatars.clear();
    const pal = map.pal;
    const W = new THREE.Group();
    this.world = W;
    this.scene.add(W);
    this.map = map;

    this.scene.fog = new THREE.Fog(pal.fog, pal.fogNear, pal.fogFar);
    this.scene.background = new THREE.Color(pal.skyBottom);
    W.add(makeSky(pal));

    const hemi = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, pal.hemiI);
    W.add(hemi);
    const sun = new THREE.DirectionalLight(pal.sun, pal.sunI);
    const sd = new THREE.Vector3(...pal.sunDir).normalize();
    const cx = map.width / 2, cz = map.depth / 2;
    sun.position.set(cx + sd.x * 80, sd.y * 80, cz + sd.z * 80);
    sun.target.position.set(cx, 0, cz);
    sun.castShadow = true;
    const S = Math.max(map.width, map.depth) * 0.62;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 10, far: 220 });
    sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    W.add(sun, sun.target);
    this.sun = sun;
    // image-based lighting from a real sky photo, kept soft so the colors stay bold
    const night = pal.decor === 'city';
    const hdr = A.hdr[night ? 'night' : 'day'];
    if (hdr) {
      if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(this.r);
      if (!this.envs) this.envs = {};
      const key = night ? 'night' : 'day';
      if (!this.envs[key]) this.envs[key] = this.pmrem.fromEquirectangular(hdr).texture;
      this.scene.environment = this.envs[key];
      this.scene.environmentIntensity = night ? 0.5 : 0.35;
      this.vmScene.environment = this.envs[key];
      this.vmScene.environmentIntensity = 0.8;
    }
    if (this.grade) this.grade.uniforms.sat.value = night ? 1.18 : 1.1;
    if (this.bloom) this.bloom.strength = night ? 0.6 : 0.28;
    W.add(makeClouds(map));

    const { solid, glow } = buildMapGeometry(map);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: this.tex, roughness: 0.82, metalness: 0.0 });
    const m1 = new THREE.Mesh(solid, mat); m1.castShadow = true; m1.receiveShadow = true;
    W.add(m1);
    if (glow) {
      const gm = new THREE.MeshBasicMaterial({ vertexColors: true, map: this.tex });
      const m2 = new THREE.Mesh(glow, gm); m2.castShadow = true;
      W.add(m2);
    }
    // ground outside the walls
    const groundCol = new THREE.Color(pal.colors[1]).lerp(new THREE.Color(pal.hemiGround), 0.4);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshLambertMaterial({ color: groundCol }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.02, cz); ground.receiveShadow = true;
    W.add(ground);
    W.add(makeDecor(map));

    // pickups
    this.pickupMeshes = map.pickups.map((p) => {
      const m = makePickup(p.type);
      m.position.set(p.x, p.y + 1, p.z);
      m.userData.baseY = p.y + 1;
      W.add(m);
      return m;
    });
    // pads get a soft glowing ring
    for (let i = 0; i < map.W * map.D; i++) if (map.pad[i]) {
      const x = (i % map.W + 0.5) * CELL, z = (((i / map.W) | 0) + 0.5) * CELL;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.08, 6, 24), new THREE.MeshBasicMaterial({ color: pal.colors[7] }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, map.h[i] + 0.25, z); ring.userData.pad = true;
      W.add(ring);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.5, 4), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85 }));
      arrow.position.set(x, map.h[i] + 0.7, z); arrow.userData.padArrow = true; arrow.userData.y0 = map.h[i] + 0.4;
      W.add(arrow);
    }
    // hill marker
    this.hill = new THREE.Group();
    const ringM = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 });
    this.hillRing = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), ringM);
    this.hillRing.rotation.x = -Math.PI / 2; this.hillRing.position.y = 0.06;
    this.hillCol = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 3, 40, 1, true), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
    this.hillCol.position.y = 1.5;
    this.hill.add(this.hillRing, this.hillCol);
    this.hill.visible = false;
    W.add(this.hill);
  }

  setHill(h, color) {
    if (!h) { this.hill.visible = false; return; }
    this.hill.visible = true;
    this.hill.position.set(h.x, h.y, h.z);
    this.hill.scale.set(h.r, 1, h.r);
    this.hillRing.material.color.set(color); this.hillCol.material.color.set(color);
  }

  // ---------------------------------------------------------------- avatars
  avatar(p) {
    let a = this.avatars.get(p.id);
    if (!a) {
      a = (A.models.character ? makeKenneyAvatar(p) : null) || makeAvatar(p);
      Object.assign(a, { vx: 0, vy: 0, vz: 0, air: 0, airT: 0, squash: 0, spawnT: 0, recoil: 0, mflash: 0, seed: (p.id * 2.39) % 6.28, gunZ: a.gunHolder.position.z, crownY: a.crown.position.y, wasAlive: true });
      this.avatars.set(p.id, a); this.scene.add(a.g);
    }
    return a;
  }
  removeAvatar(id) { const a = this.avatars.get(id); if (a) { this.scene.remove(a.g); disposeTree(a.g); this.avatars.delete(id); } }

  updateAvatar(p, dt, t, showTag) {
    const a = this.avatar(p);
    // spawn-in: pop up out of a light beam
    if (p.alive && !a.wasAlive && this.map) { a.spawnT = 1; this.spawnBeam(p.x, p.y, p.z, p.color); }
    a.wasAlive = p.alive;
    const showSelf = this.celebrate && this.celebrate.has(p.id);
    a.g.visible = p.alive && (!p.isMe || !!this.endCam);
    if (!a.g.visible) { a.py = undefined; return; }
    // velocity from movement so remote players and bots animate the same way
    const ddt = Math.max(dt, 1e-3);
    if (a.py === undefined) { a.px = p.x; a.py = p.y; a.pz = p.z; }
    const vx = (p.x - a.px) / ddt, vz = (p.z - a.pz) / ddt, vy = (p.y - a.py) / ddt;
    a.px = p.x; a.py = p.y; a.pz = p.z;
    const kv = Math.min(1, dt * 10);
    a.vx += (vx - a.vx) * kv; a.vz += (vz - a.vz) * kv; a.vy += (vy - a.vy) * kv;
    const gh = this.map ? groundAt(this.map, p.x, p.z, 0.3) : p.y;
    const airNow = p.y - gh > 0.3;
    a.air += ((airNow ? 1 : 0) - a.air) * Math.min(1, dt * 12);
    if (airNow) a.airT += dt;
    else { if (a.airT > 0.35) { a.squash = Math.min(1, a.airT * 0.9); this.burst(p.x, p.y + 0.05, p.z, ['#d9d4c7', '#b8b2a5'], 6, { speed: 2.4, size: 0.16, life: 0.45, up: 0.6, grav: 3 }); } a.airT = 0; }
    a.squash = Math.max(0, a.squash - dt * 5);
    a.spawnT = Math.max(0, a.spawnT - dt * 2.2);
    a.recoil = Math.max(0, a.recoil - dt * 9);
    a.mflash = Math.max(0, a.mflash - dt);

    a.g.position.set(p.x, p.y, p.z);
    a.g.rotation.y = p.yaw;
    // spawn pop (elastic) and landing squash
    const sp0 = a.spawnT > 0 ? 1 - a.spawnT : 1;
    const pop = a.spawnT > 0 ? 1 - Math.pow(2, -9 * sp0) * Math.cos(sp0 * 9) : 1;
    const sq = Math.sin(a.squash * Math.PI) * 0.22 * a.squash;
    a.g.scale.set(pop * (1 + sq * 0.6), pop * (1 - sq), pop * (1 + sq * 0.6));

    const crouch = p.crouch ? 0.62 : 1;
    a.body.scale.y += (crouch - a.body.scale.y) * Math.min(1, dt * 14);
    const sp = Math.hypot(a.vx, a.vz);
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    const fwdV = -s * a.vx - c * a.vz, sideV = c * a.vx - s * a.vz;
    const ground = 1 - a.air;
    a.walk += dt * sp * 1.6 * ground;
    const sw = Math.sin(a.walk) * Math.min(1, sp / 5) * 0.7 * ground;
    // lean into turns/strafes and forward when sprinting; knock back when hit
    const leanZ = Math.max(-0.22, Math.min(0.22, -sideV * 0.025));
    const leanX = Math.max(-0.12, Math.min(0.18, -fwdV * 0.015)) + a.flash * 0.28;
    a.body.rotation.z += (leanZ - a.body.rotation.z) * Math.min(1, dt * 8);
    a.body.rotation.x += (-leanX - a.body.rotation.x) * Math.min(1, dt * 10);
    // airborne: legs tuck, one forward one back
    a.legL.rotation.x = sw - a.air * 0.75; a.legR.rotation.x = -sw + a.air * 0.45;
    const idle = Math.max(0, 1 - sp / 1.2) * ground;
    if (a.kenney) {
      a.armL.rotation.x = -sw * 0.6 - a.air * 1.1 - a.recoil * 0.2;
      a.armL.rotation.z = a.air * 0.5;
      a.antenna.rotation.x = -Math.min(0.5, sp * 0.05) + Math.sin(t * 9 + a.walk) * 0.05 * Math.min(1, sp / 4) + a.vy * 0.03 + Math.sin(t * 2.3 + a.seed) * 0.08 * idle;
      a.antenna.rotation.z = Math.sin(t * 1.7 + a.seed) * 0.1 * idle;
      a.model.position.y = Math.abs(Math.sin(a.walk)) * 0.05 * Math.min(1, sp / 5) + Math.sin(t * 2.2 + a.seed) * 0.012 * idle;
      a.model.rotation.z = Math.sin(a.walk) * 0.04 * Math.min(1, sp / 5);
      a.model.rotation.y = Math.PI + Math.sin(t * 0.6 + a.seed) * 0.12 * idle;
    } else {
      a.head.rotation.y = Math.sin(t * 0.6 + a.seed) * 0.25 * idle;
    }
    a.armPivot.rotation.x = -p.pitch * 0.8 + a.recoil * 0.35 - a.air * 0.15;
    a.gunHolder.position.z = a.gunZ + a.recoil * 0.09;
    a.head.rotation.x = -p.pitch * 0.5;
    if (a.weapon !== p.weapon) setAvatarGun(a, p.weapon);
    if (a.gunFlash) { a.gunFlash.visible = a.mflash > 0; if (a.gunFlash.visible) { a.gunFlash.rotation.z = Math.random() * 3; a.gunFlash.scale.setScalar(0.8 + Math.random() * 0.6); } }
    // match over: winners dance, everyone else slumps
    if (this.endCam) {
      if (showSelf) {
        const b = t * 7 + a.seed;
        a.g.position.y += Math.abs(Math.sin(b)) * 0.55;
        a.g.rotation.y = p.yaw + Math.sin(t * 1.4) * 1.2;
        a.armPivot.rotation.x = -1.9 + Math.sin(b * 2) * 0.25;
        if (a.kenney) { a.armL.rotation.x = -2.6 + Math.sin(b * 2 + 1) * 0.3; a.armL.rotation.z = 0.3; }
        a.body.rotation.z = Math.sin(b) * 0.15;
        a.legL.rotation.x = Math.sin(b) * 0.5; a.legR.rotation.x = -Math.sin(b) * 0.5;
      } else {
        a.body.rotation.x = 0.35; a.head.rotation.x = 0.5;
        a.armPivot.rotation.x = 0.9;
        if (a.kenney) a.antenna.rotation.x = 0.7;
      }
    }
    a.crown.visible = !!p.leader;
    a.crown.rotation.y = t * 2;
    a.crown.position.y = a.crownY + Math.sin(t * 3) * 0.06;
    a.boost.visible = !!p.overdrive;
    if (a.boost.visible) { a.boost.rotation.y = -t * 4; a.boost.position.y = 0.15 + (Math.sin(t * 5) * 0.5 + 0.5) * 1.6; }
    a.tag.visible = showTag && !this.endCam;
    if (a.teamColor !== p.color) { a.teamColor = p.color; a.setColor(p.color); }
    const f0 = a.flash;
    a.flash = Math.max(0, a.flash - dt * 6);
    const glow = a.spawnT * 0.6;
    if (f0 > 0 || a.flash > 0 || glow > 0 || a.glowed) { a.glowed = glow > 0; for (const m of a.mats) m.emissive.setRGB(a.flash + glow, a.flash * 0.3 + glow, a.flash * 0.3 + glow); }
  }
  avatarFired(id) { const a = this.avatars.get(id); if (a) { a.recoil = 1; a.mflash = 0.06; } }
  spawnBeam(x, y, z, color) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 7, 20, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(x, y + 3.5, z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.9, 32), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, y + 0.06, z);
    this.scene.add(m, ring);
    this.fx.push({ kind: 'beam', m, ring, t: 0, life: 0.7 });
    this.burst(x, y + 0.4, z, [color, '#ffffff'], 12, { speed: 1.6, size: 0.08, life: 0.8, up: 4, grav: 2 });
  }
  shockwave(x, y, z, color, size = 4, life = 0.45) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, y + 0.08, z);
    this.scene.add(ring);
    this.fx.push({ kind: 'ring', ring, t: 0, life, size });
  }
  impact(x, y, z, color) {
    if (!this.sparkTex) this.sparkTex = A.sprites.burst || flashTex();
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sparkTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.set(x, y, z); sp.scale.setScalar(0.5);
    sp.material.rotation = Math.random() * 6;
    this.scene.add(sp);
    this.fx.push({ kind: 'spark', sp, t: 0, life: 0.14 });
  }
  collect(x, y, z, color) {
    this.shockwave(x, y, z, color, 3, 0.4);
    this.burst(x, y + 0.8, z, [color, '#ffffff'], 16, { speed: 3, size: 0.09, life: 0.6, up: 3, grav: 6 });
  }
  updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt;
      const k = Math.min(1, f.t / f.life);
      if (f.kind === 'beam') { f.m.scale.set(1 - k * 0.8, 1 + k * 0.3, 1 - k * 0.8); f.m.material.opacity = 0.6 * (1 - k); f.ring.scale.setScalar(1 + k * 2.5); f.ring.material.opacity = 1 - k; }
      if (f.kind === 'ring') { f.ring.scale.setScalar(0.3 + k * f.size); f.ring.material.opacity = 1 - k; }
      if (f.kind === 'spark') { f.sp.scale.setScalar(0.5 + k * 0.5); f.sp.material.opacity = 1 - k; }
      if (k >= 1) { for (const o of [f.m, f.ring, f.sp]) if (o) { this.scene.remove(o); disposeTree(o); } this.fx.splice(i, 1); }
    }
  }
  hitFlash(id) { const a = this.avatars.get(id); if (a) a.flash = 1; }

  // ---------------------------------------------------------------- viewmodel
  setViewWeapon(key) {
    if (this.vmKey === key) return;
    this.vmKey = key;
    if (this.vm) { this.vmScene.remove(this.vm); disposeTree(this.vm); }
    this.vm = makeKenneyGun(key, true) || makeGunModel(key, true);
    if (!this.vm.userData.kenney) this.vm.scale.setScalar(0.44);
    this.vmScene.add(this.vm);
    this.vmSwitch = 1;
  }

  // ---------------------------------------------------------------- effects
  initParticles() {
    const N = 600;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    this.parts = new THREE.InstancedMesh(geo, mat, N);
    this.parts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parts.castShadow = false;
    this.parts.frustumCulled = false;
    this.pdata = [];
    for (let i = 0; i < N; i++) { this.pdata.push({ life: 0 }); this.parts.setColorAt(i, new THREE.Color('#fff')); }
    this.pnext = 0;
    this.scene.add(this.parts);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  burst(x, y, z, color, n, { speed = 4, size = 0.08, life = 0.5, up = 2, grav = 18 } = {}) {
    for (let k = 0; k < n; k++) {
      const i = this.pnext; this.pnext = (this.pnext + 1) % this.pdata.length;
      const p = this.pdata[i];
      p.x = x; p.y = y; p.z = z;
      p.vx = (Math.random() - 0.5) * speed * 2; p.vy = Math.random() * speed + up; p.vz = (Math.random() - 0.5) * speed * 2;
      p.life = life * (0.6 + Math.random() * 0.6); p.max = p.life; p.size = size * (0.6 + Math.random() * 0.8);
      p.rx = Math.random() * 6; p.ry = Math.random() * 6; p.spin = (Math.random() - 0.5) * 12; p.grav = grav;
      this._c.set(Array.isArray(color) ? color[k % color.length] : color);
      this.parts.setColorAt(i, this._c);
    }
    this.parts.instanceColor.needsUpdate = true;
  }

  // a defeated player bursts into chunky cubes
  shatter(p) {
    const a = this.avatars.get(p.id);
    const cols = [p.color, '#2b2f3a', '#ffe2c4', p.color];
    this.burst(p.x, p.y + 1, p.z, cols, 26, { speed: 4, size: 0.24, life: 1.6, up: 3, grav: 16 });
    this.burst(p.x, p.y + 1, p.z, ['#ffffff', p.color], 14, { speed: 6, size: 0.07, life: 0.5, up: 2, grav: 4 });
    this.shockwave(p.x, p.y, p.z, p.color, 5, 0.5);
    this.impact(p.x, p.y + 1, p.z, p.color);
    if (a) a.g.visible = false;
  }

  tracer(from, to, color) {
    let t = this.tracers.find((x) => x.life <= 0);
    if (!t) {
      if (this.tracers.length > 40) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      t = { m, life: 0 };
      this.tracers.push(t);
      this.scene.add(m);
    }
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    t.m.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    t.m.scale.set(0.035, 0.035, len);
    t.m.lookAt(to.x, to.y, to.z);
    t.m.material.color.set(color);
    t.m.visible = true;
    t.life = 0.09; t.max = 0.09;
  }

  updateEffects(dt, t) {
    const m = this._m, q = this._q, e = this._e, v = this._v, s = this._s;
    const map = this.map;
    for (let i = 0; i < this.pdata.length; i++) {
      const p = this.pdata[i];
      if (p.life <= 0) { if (p.max) { m.makeScale(0, 0, 0); this.parts.setMatrixAt(i, m); p.max = 0; } continue; }
      p.life -= dt;
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (map) {
        const gh = map.h[Math.floor(p.z / CELL) * map.W + Math.floor(p.x / CELL)] ?? 0;
        if (p.y < gh + p.size / 2) { p.y = gh + p.size / 2; p.vy *= -0.35; p.vx *= 0.7; p.vz *= 0.7; p.spin *= 0.6; }
      }
      p.rx += p.spin * dt; p.ry += p.spin * dt * 0.7;
      const k = Math.min(1, p.life / (p.max * 0.4));
      e.set(p.rx, p.ry, 0); q.setFromEuler(e);
      v.set(p.x, p.y, p.z); s.setScalar(p.size * k);
      m.compose(v, q, s);
      this.parts.setMatrixAt(i, m);
    }
    this.parts.instanceMatrix.needsUpdate = true;
    for (const tr of this.tracers) {
      if (tr.life <= 0) { tr.m.visible = false; continue; }
      tr.life -= dt;
      tr.m.material.opacity = Math.max(0, tr.life / tr.max);
    }
    if (this.pickupMeshes) this.pickupMeshes.forEach((m, i) => { m.rotation.y = t * 1.6; m.position.y = m.userData.baseY + Math.sin(t * 2.4 + i) * 0.15; });
    if (this.world) this.world.children.forEach((c) => {
      if (c.userData.padArrow) c.position.y = c.userData.y0 + ((t * 1.5) % 1) * 0.8;
      if (c.userData.clouds) c.children.forEach((k) => { k.position.x += k.userData.v * dt; if (k.position.x > k.userData.max) k.position.x = k.userData.min; });
    });
    this.updateNadesAndBooms(dt, t);
    this.updateFx(dt);
    this.updateShells(dt);
    if (this.hill && this.hill.visible) this.hillCol.material.opacity = 0.08 + Math.sin(t * 3) * 0.03;
  }

  setPickupVisible(i, v) { if (this.pickupMeshes && this.pickupMeshes[i]) this.pickupMeshes[i].visible = v; }

  // ---------------------------------------------------------------- frame
  render(view) {
    const cam = this.camera;
    cam.position.set(view.x, view.y, view.z);
    cam.rotation.set(view.pitch, view.yaw, view.roll || 0, 'YXZ');
    const fov = view.fov || this.baseFov;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (this.shake > 0) {
      const sk = this.shake * shakeScale();
      cam.position.x += (Math.random() - 0.5) * sk * 0.25;
      cam.position.y += (Math.random() - 0.5) * sk * 0.25;
      cam.rotation.z += (Math.random() - 0.5) * sk * 0.04;
      this.shake = Math.max(0, this.shake - 0.05);
    }
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - 2.5);
    if (this.vm) this.vm.visible = this.vm.visible && !!view.showGun;
    if (this.composer) {
      this.grade.uniforms.hurt.value = view.hurt || 0;
      this.vmPass.enabled = !!(view.showGun && this.vm);
      if (this.ao) this.ao.enabled = !view.menu;
      this.composer.render();
      return;
    }
    this.r.clear();
    this.r.render(this.scene, cam);
    if (view.showGun && this.vm) {
      this.r.clearDepth();
      this.r.render(this.vmScene, this.vmCamera);
    }
  }

  flashMuzzle(x, y, z, color) { this.muzzleLight.position.set(x, y, z); this.muzzleLight.color.set(color); this.muzzleLight.intensity = 6; }

  // ---------------------------------------------------------------- grenades & explosions
  addNade(n) {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), new THREE.MeshStandardMaterial({ color: '#2d3142', roughness: 0.4, metalness: 0.5, flatShading: true }));
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 6, 16), new THREE.MeshBasicMaterial({ color: '#ff5d3d' }));
    band.rotation.x = Math.PI / 2;
    g.add(ball, band);
    ball.castShadow = true;
    g.userData.band = band;
    this.scene.add(g);
    this.nadeMeshes.set(n.id, { g, n });
  }
  explosion(x, y, z) {
    const flash = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flash.position.set(x, y, z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, y + 0.1, z);
    this.scene.add(flash, ring);
    this.booms.push({ flash, ring, t: 0 });
    this.burst(x, y + 0.3, z, ['#ffb23d', '#ff5d3d', '#ffe14d', '#3a3a44'], 34, { speed: 7, size: 0.16, life: 0.9, up: 5 });
    this.burst(x, y + 0.3, z, ['#5a5a66', '#7a7a88'], 14, { speed: 3, size: 0.4, life: 1.4, up: 3, grav: 2 });
    this.muzzleLight.position.set(x, y + 1, z); this.muzzleLight.color.set('#ffb060'); this.muzzleLight.intensity = 40 * flashScale();
    const d = this.camera.position.distanceTo(new THREE.Vector3(x, y, z));
    this.shake = Math.max(this.shake, Math.max(0, 1.2 - d / 14));
  }
  updateNadesAndBooms(dt, t) {
    for (const [id, o] of this.nadeMeshes) {
      if (o.n.done || o.n.t > 3) { this.scene.remove(o.g); disposeTree(o.g); this.nadeMeshes.delete(id); continue; }
      o.g.position.set(o.n.x, o.n.y, o.n.z);
      o.g.rotation.x += dt * 8; o.g.rotation.z += dt * 5;
      o.g.userData.band.material.color.set(Math.sin(o.n.t * (6 + o.n.t * 14)) > 0 ? '#ff3d2d' : '#ffe14d');
    }
    for (let i = this.booms.length - 1; i >= 0; i--) {
      const b = this.booms[i]; b.t += dt;
      const k = b.t / 0.45;
      b.flash.scale.setScalar(1 + k * 5); b.flash.material.opacity = Math.max(0, 1 - k);
      b.ring.scale.setScalar(1 + k * 9); b.ring.material.opacity = Math.max(0, 0.8 - k);
      if (k >= 1) { this.scene.remove(b.flash, b.ring); disposeTree(b.flash); disposeTree(b.ring); this.booms.splice(i, 1); }
    }
  }

  // brass shells flicked out of the first-person gun
  ejectShell() {
    if (!this.vm || !this.vm.visible) return;
    let sh = this.shells.find((x) => x.life <= 0);
    if (!sh) {
      if (this.shells.length > 14) return;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.028, 6), new THREE.MeshStandardMaterial({ color: '#e8b04a', metalness: 0.8, roughness: 0.3, emissive: '#3a2200' }));
      this.vmScene.add(m);
      sh = { m, life: 0 }; this.shells.push(sh);
    }
    sh.m.position.set(this.vm.position.x + 0.02, this.vm.position.y + 0.05, this.vm.position.z + 0.12);
    sh.vx = 0.7 + Math.random() * 0.4; sh.vy = 0.9 + Math.random() * 0.4; sh.vz = 0.1 + Math.random() * 0.2;
    sh.rx = Math.random() * 20; sh.rz = Math.random() * 20;
    sh.life = 0.5; sh.m.visible = true;
  }
  updateShells(dt) {
    for (const sh of this.shells) {
      if (sh.life <= 0) { sh.m.visible = false; continue; }
      sh.life -= dt; sh.vy -= 4.5 * dt;
      sh.m.position.x += sh.vx * dt; sh.m.position.y += sh.vy * dt; sh.m.position.z += sh.vz * dt;
      sh.m.rotation.x += sh.rx * dt; sh.m.rotation.z += sh.rz * dt;
    }
  }

  // gun sway / recoil / reload animation
  animateGun(st, dt) {
    if (!this.vm) return;
    this.vmSwitch = Math.max(0, (this.vmSwitch || 0) - dt * 4);
    const bob = st.bob;
    const K = this.vm.userData.kenney;
    const x = (K ? 0.2 : 0.15) + Math.cos(bob) * 0.012 * st.moveAmt + st.swayX;
    const y = (K ? -0.135 : -0.14) + Math.abs(Math.sin(bob)) * 0.014 * st.moveAmt - st.kick * 0.03 - this.vmSwitch * 0.25 + st.swayY - st.land * 0.04;
    const z = (K ? -0.55 : -0.3) + st.kick * 0.05;
    const sw = this.vmSwitch;
    let rx = st.kick * 0.25 + sw * 0.9, rz = sw * 0.6 + (st.slide || 0) * 0.32 - (st.air || 0) * 0.04;
    if (st.reload > 0) { const k = Math.sin(Math.min(1, st.reload) * Math.PI); rx -= k * 0.7; rz = k * 0.4; }
    if (st.scoped) { this.vm.visible = false; return; }
    this.vm.visible = true;
    this.vm.position.set(x - (st.slide || 0) * 0.05, y + (st.air || 0) * 0.02 - (st.throwT || 0) * 0.3, z);
    this.vm.rotation.set(rx, K ? 0.09 : 0, rz + (K ? -0.04 : 0));
    const fl = this.vm.userData.flash;
    if (fl) { fl.visible = st.flash > 0; fl.rotation.z = Math.random() * 3; fl.scale.setScalar(0.8 + Math.random() * 0.5); }
  }
}

// ==================================================================== builders

function makeBlockTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  // gentle noise so flat colors aren't dead
  const img = g.getImageData(0, 0, 128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = 244 + Math.random() * 11;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = n;
  }
  g.putImageData(img, 0, 0);
  // crisp bevel edges
  g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, 124, 128, 4); g.fillRect(124, 0, 4, 128);
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, 0, 128, 3); g.fillRect(0, 0, 3, 128);
  g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(4, 4, 120, 120);
  g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(10, 10, 108, 108);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

function hash(x, z) { let h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

function buildMapGeometry(map) {
  const pal = map.pal;
  const cols = pal.colors.map((c) => new THREE.Color(c));
  const bufs = { solid: newBuf(), glow: newBuf() };
  const H = (cx, cz) => (cx < 0 || cz < 0 || cx >= map.W || cz >= map.D) ? -1 : map.h[cz * map.W + cx];
  const tmp = new THREE.Color();
  for (let cz = 0; cz < map.D; cz++) for (let cx = 0; cx < map.W; cx++) {
    const i = cz * map.W + cx, h = map.h[i];
    let ci = map.c[i];
    if (h === 0 && ci <= 1) ci = ((cx >> 1) + (cz >> 1)) & 1;
    const isGlow = pal.glow.includes(ci) && !(ci === 7 && !map.pad[i]);
    const B = isGlow ? bufs.glow : bufs.solid;
    const vary = 0.95 + hash(cx, cz) * 0.08;
    tmp.copy(cols[ci]).multiplyScalar(vary);
    const x0 = cx * CELL, x1 = x0 + CELL, z0 = cz * CELL, z1 = z0 + CELL;
    // top face with corner shading near taller neighbours
    const ao = (dx, dz) => {
      const a = H(cx + dx, cz) > h + 0.01, b = H(cx, cz + dz) > h + 0.01, c = H(cx + dx, cz + dz) > h + 0.01;
      return a || b ? 0.68 : c ? 0.82 : 1;
    };
    quad(B, [x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [0, 1, 0], tmp,
      [ao(-1, 1), ao(1, 1), ao(1, -1), ao(-1, -1)], [0, 0, 1, 0, 1, 1, 0, 1]);
    // sides
    const sideCol = tmp.clone().multiplyScalar(0.93);
    const sides = [
      [1, 0, [x1, z1], [x1, z0], [1, 0, 0]],
      [-1, 0, [x0, z0], [x0, z1], [-1, 0, 0]],
      [0, 1, [x0, z1], [x1, z1], [0, 0, 1]],
      [0, -1, [x1, z0], [x0, z0], [0, 0, -1]],
    ];
    for (const [dx, dz, a, b, n] of sides) {
      let nh = H(cx + dx, cz + dz);
      if (nh < 0) continue; // outside of the map: never seen
      if (nh >= h) continue;
      // split tall faces into 1 m bands so the texture stays square-ish
      const y0 = nh, y1 = h;
      quad(B, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], n, sideCol,
        [0.62, 0.62, 1, 1], [0, y0, 1, y0, 1, y1, 0, y1]);
    }
  }
  const mk = (B) => {
    if (!B.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
    g.setIndex(B.idx);
    g.computeBoundingSphere();
    return g;
  };
  return { solid: mk(bufs.solid), glow: mk(bufs.glow) };
}
function newBuf() { return { p: [], n: [], c: [], uv: [], idx: [] }; }
function quad(B, a, b, c, d, n, col, shade, uv) {
  const base = B.p.length / 3;
  for (const [k, v] of [a, b, c, d].entries()) {
    B.p.push(...v); B.n.push(...n);
    B.c.push(col.r * shade[k], col.g * shade[k], col.b * shade[k]);
    B.uv.push(uv[k * 2], uv[k * 2 + 1]);
  }
  B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function makeSky(pal) {
  const geo = new THREE.SphereGeometry(450, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(pal.skyTop) }, bottom: { value: new THREE.Color(pal.skyBottom) },
      sunDir: { value: new THREE.Vector3(...pal.sunDir).normalize() }, sunCol: { value: new THREE.Color(pal.sun) },
      stars: { value: pal.decor === 'city' ? 1 : 0 },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; uniform float stars; varying vec3 vP;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
      void main(){ float y = clamp(vP.y*1.4+0.1,0.0,1.0); vec3 c = mix(bottom, top, pow(y,0.8));
        float s = max(dot(vP, sunDir),0.0); c += sunCol*(pow(s,600.0)*1.6 + pow(s,12.0)*0.18);
        if(stars>0.5){ vec3 q = floor(vP*260.0); float st = step(0.997, h(q)); c += vec3(st)*smoothstep(0.1,0.5,vP.y); }
        gl_FragColor = vec4(c,1.0); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.onBeforeRender = (r, s, cam) => m.position.copy(cam.position);
  m.renderOrder = -1;
  return m;
}

function lowMat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...opts }); }

function makeDecor(map) {
  const g = new THREE.Group();
  const pal = map.pal;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cx = map.width / 2, cz = map.depth / 2;
  const n = map.pal.decor === 'city' ? 46 : 70;
  for (let k = 0; k < n; k++) {
    // ring around the arena
    const ang = rnd() * Math.PI * 2;
    const rx = map.width / 2 + 6 + rnd() * 40, rz = map.depth / 2 + 6 + rnd() * 40;
    const x = cx + Math.cos(ang) * rx, z = cz + Math.sin(ang) * rz;
    let o;
    const s = 0.8 + rnd() * 0.9;
    if (pal.decor === 'palms') {
      o = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 7, 6), lowMat('#b98552'));
      trunk.position.y = 3.5; trunk.rotation.z = (rnd() - 0.5) * 0.3;
      o.add(trunk);
      for (let l = 0; l < 6; l++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.6, 4, 4), lowMat(rnd() < 0.5 ? '#3fae6a' : '#53c27a'));
        leaf.position.set(Math.cos(l) * 1.4, 7, Math.sin(l) * 1.4);
        leaf.rotation.set(Math.sin(l) * 1.3, 0, -Math.cos(l) * 1.3);
        o.add(leaf);
      }
    } else if (pal.decor === 'pines') {
      o = new THREE.Group();
      for (let l = 0; l < 3; l++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.4 - l * 0.6, 3.2, 7), lowMat(l === 2 ? '#ffffff' : '#3d7d7a'));
        cone.position.y = 2.5 + l * 2; o.add(cone);
      }
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2, 6), lowMat('#6b4a3a'));
      trunk.position.y = 1; o.add(trunk);
    } else if (pal.decor === 'trees') {
      o = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 5, 6), lowMat('#7a5a3f'));
      trunk.position.y = 2.5; o.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(2.8, 0), lowMat(rnd() < 0.5 ? '#4f9e4a' : '#6dbb52'));
      crown.position.y = 6; o.add(crown);
    } else {
      o = new THREE.Group();
      const h = 12 + rnd() * 40, w = 6 + rnd() * 8;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), lowMat('#1d1838'));
      b.position.y = h / 2; o.add(b);
      const glowC = pal.colors[3 + Math.floor(rnd() * 3)];
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.4, w + 0.2), new THREE.MeshBasicMaterial({ color: glowC }));
      strip.position.y = h; o.add(strip);
      for (let wy = 4; wy < h - 2; wy += 4) {
        if (rnd() < 0.4) continue;
        const win = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.5, w * 0.6), new THREE.MeshBasicMaterial({ color: rnd() < 0.5 ? '#ffd37a' : '#8fe8ff' }));
        win.position.y = wy; o.add(win);
      }
    }
    o.position.set(x, 0, z);
    o.scale.setScalar(s);
    g.add(o);
  }
  return g;
}

function makePickup(type) {
  const g = new THREE.Group();
  if (type === 'health') {
    const m = new THREE.MeshStandardMaterial({ color: '#4dff88', emissive: '#1eaa4c', emissiveIntensity: 0.6, roughness: 0.4 });
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.24, 0.24), m);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.7, 0.24), m);
    g.add(a, b);
  } else {
    const m = new THREE.MeshStandardMaterial({ color: '#ffd23d', emissive: '#ff7a00', emissiveIntensity: 0.7, roughness: 0.3, flatShading: true });
    g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), m));
  }
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.12, 16), new THREE.MeshBasicMaterial({ color: type === 'health' ? '#bfffd4' : '#fff0b0', transparent: true, opacity: 0.6 }));
  base.position.y = -0.95;
  g.add(base);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

// chunky little character
function makeAvatar(p) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.6, flatShading: true });
  const dark = lowMat('#2b2f3a');
  const skin = lowMat('#ffe2c4');
  const visor = new THREE.MeshStandardMaterial({ color: '#141824', roughness: 0.15, metalness: 0.4 });
  const body = new THREE.Group();
  g.add(body);
  const legL = new THREE.Group(), legR = new THREE.Group();
  const legGeo = new THREE.BoxGeometry(0.26, 0.8, 0.3); legGeo.translate(0, -0.4, 0);
  legL.add(new THREE.Mesh(legGeo, dark)); legR.add(new THREE.Mesh(legGeo, dark));
  legL.position.set(-0.17, 0.8, 0); legR.position.set(0.17, 0.8, 0);
  body.add(legL, legR);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.62, 0.42), bodyMat);
  torso.position.y = 1.1; body.add(torso);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.44), dark); belt.position.y = 0.82; body.add(belt);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.16), dark); pack.position.set(0, 1.12, 0.28); body.add(pack);
  const head = new THREE.Group(); head.position.y = 1.42; body.add(head);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.44), skin); skull.position.y = 0.21; head.add(skull);
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.48), bodyMat); helmet.position.y = 0.42; head.add(helmet);
  const vis = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.05), visor); vis.position.set(0, 0.24, -0.23); head.add(vis);
  const armPivot = new THREE.Group(); armPivot.position.set(0, 1.28, 0); body.add(armPivot);
  const armGeo = new THREE.BoxGeometry(0.18, 0.18, 0.55);
  const armL = new THREE.Mesh(armGeo, bodyMat); armL.position.set(-0.3, -0.06, -0.22); armL.rotation.y = -0.4;
  const armR = new THREE.Mesh(armGeo, bodyMat); armR.position.set(0.3, -0.06, -0.24);
  armPivot.add(armL, armR);
  const gunHolder = new THREE.Group(); gunHolder.position.set(0.12, -0.05, -0.55); armPivot.add(gunHolder);
  // crown for the current leader (bounty), drawn through walls
  const crown = new THREE.Group();
  const cm = new THREE.MeshBasicMaterial({ color: '#ffd23d', depthTest: false, transparent: true });
  const ringC = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 8, 1, true), cm);
  crown.add(ringC);
  for (let k = 0; k < 4; k++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 4), cm); sp.position.set(Math.cos(k * Math.PI / 2) * 0.24, 0.15, Math.sin(k * Math.PI / 2) * 0.24); crown.add(sp); }
  crown.position.y = 2.35; crown.renderOrder = 10; crown.traverse((o) => { o.renderOrder = 10; });
  g.add(crown);
  // overdrive aura
  const boost = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.05, 6, 20), new THREE.MeshBasicMaterial({ color: '#ffb000' }));
  boost.rotation.x = Math.PI / 2; boost.position.y = 0.15; g.add(boost);
  const tag = makeNameTag(p.name, p.color);
  tag.position.y = 2.15; g.add(tag);
  g.traverse((o) => { if (o.isMesh && o !== ringC) o.castShadow = true; });
  return { g, body, legL, legR, head, armPivot, gunHolder, crown, boost, tag, bodyMat, mats: [bodyMat], setColor: (c) => bodyMat.color.set(c), walk: 0, flash: 0, weapon: null };
}

// Kenney's little robot, recolored per player
function makeKenneyAvatar(p) {
  const model = cloneModel('character');
  if (!model) return null;
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  model.scale.setScalar(1.62);
  model.rotation.y = Math.PI;
  body.add(model);
  const find = (n) => model.getObjectByName(n) || new THREE.Object3D();
  const mats = [];
  model.traverse((o) => { if (o.isMesh) { o.material.emissive = new THREE.Color(0); mats.push(o.material); o.material.userData.baseMap = o.material.map; } });
  const setColor = (c) => { for (const m of mats) if (m.userData.baseMap) { m.map = recolorTexture(m.userData.baseMap, c, pickSuit); m.needsUpdate = true; } };
  const armPivot = new THREE.Group(); armPivot.position.set(0, 0.95, 0); body.add(armPivot);
  const gunHolder = new THREE.Group(); gunHolder.position.set(0.32, -0.05, -0.38); armPivot.add(gunHolder);
  const head = new THREE.Group();
  const crown = new THREE.Group();
  const cm = new THREE.MeshBasicMaterial({ color: '#ffd23d', depthTest: false, transparent: true });
  crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 8, 1, true), cm));
  for (let k = 0; k < 4; k++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 4), cm); sp.position.set(Math.cos(k * Math.PI / 2) * 0.24, 0.15, Math.sin(k * Math.PI / 2) * 0.24); crown.add(sp); }
  crown.position.y = 2.45; crown.traverse((o) => { o.renderOrder = 10; });
  g.add(crown);
  const boost = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.05, 6, 20), new THREE.MeshBasicMaterial({ color: '#ffb000' }));
  boost.rotation.x = Math.PI / 2; boost.position.y = 0.12; g.add(boost);
  const tag = makeNameTag(p.name, p.color);
  tag.position.y = 2.15; g.add(tag);
  // soft round contact shadow so they sit on the ground
  return {
    g, body, model, kenney: true, legL: find('leg-left'), legR: find('leg-right'), armL: find('arm-left'), antenna: find('antenna'),
    head, armPivot, gunHolder, crown, boost, tag, mats, setColor, walk: Math.random() * 6, flash: 0, weapon: null,
  };
}

// Kenney blasters, stretched and recolored into each weapon
const GUN_SHAPES = {
  rifle: ['repeater', 1, 1, 1.15], smg: ['repeater', 0.85, 0.85, 0.82], rail: ['repeater', 0.85, 0.9, 1.6],
  scatter: ['blaster', 1.3, 1.2, 1.0], cannon: ['blaster', 1.05, 1.05, 1.12], pistol: ['blaster', 0.8, 0.8, 0.85],
};
function makeKenneyGun(key, first) {
  const shape = GUN_SHAPES[key];
  if (!shape || !A.models[shape[0]]) return null;
  const m = cloneModel(shape[0]);
  const w = WEAPONS[key];
  m.traverse((o) => { if (o.isMesh && o.material.map) { o.material.map = recolorTexture(o.material.map, w.color, pickAccent); o.material.roughness = 0.45; o.material.metalness = 0.25; } if (o.isMesh) o.castShadow = !first; });
  const wrap = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(m);
  inner.rotation.y = Math.PI;
  wrap.add(inner);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const L = first ? 0.3 : 0.5;
  const k = L / size.z;
  m.position.sub(new THREE.Vector3(-ctr.x, ctr.y, -ctr.z)); // centre it
  inner.scale.set(k * shape[1], k * shape[2], k * shape[3]);
  const muzzleZ = -(size.z / 2) * k * shape[3];
  wrap.userData.muzzleZ = muzzleZ;
  wrap.userData.kenney = true;
  if (first) {
    const tex = A.sprites.burst || flashTex();
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial({ map: tex, color: w.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    flash.position.set(0, 0.02, muzzleZ - 0.03);
    flash.visible = false;
    wrap.add(flash);
    wrap.userData.flash = flash;
  }
  return wrap;
}

function makeClouds(map) {
  const g = new THREE.Group();
  g.userData.clouds = true;
  const src = A.models.cloud;
  if (!src) return g;
  const night = map.pal.decor === 'city';
  const cx = map.width / 2, cz = map.depth / 2;
  const mat = new THREE.MeshLambertMaterial({ color: night ? '#5b4a8a' : '#ffffff', emissive: night ? '#21183a' : '#a3afc2', fog: false });
  for (let i = 0; i < 14; i++) {
    // a puffy cluster of Kenney cloud blocks
    const c = new THREE.Group();
    const n = 3 + ((Math.random() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const b = src.scene.clone(true);
      b.traverse((o) => { if (o.isMesh) o.material = mat; });
      const sz = 0.6 + Math.random() * 0.6 - k * 0.08;
      b.scale.set(sz * 1.3, sz * 0.8, sz);
      b.position.set((k - n / 2) * 0.7 + Math.random() * 0.3, (k % 2) * 0.35 + Math.random() * 0.2, (Math.random() - 0.5) * 0.6);
      c.add(b);
    }
    const s = 10 + Math.random() * 10;
    c.scale.set(s, s, s);
    const a = Math.random() * Math.PI * 2, r = 110 + Math.random() * 140;
    c.position.set(cx + Math.cos(a) * r, 55 + Math.random() * 45, cz + Math.sin(a) * r);
    c.userData.v = 1.2 + Math.random() * 1.5; c.userData.min = cx - 260; c.userData.max = cx + 260;
    g.add(c);
  }
  return g;
}

function setAvatarGun(a, key) {
  a.weapon = key;
  for (const c of [...a.gunHolder.children]) { a.gunHolder.remove(c); disposeTree(c); }
  if (!key) return;
  const k = makeKenneyGun(key, false);
  const m = k || makeGunModel(key, false);
  if (!k) m.scale.setScalar(0.9);
  a.gunHolder.add(m);
  const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: A.sprites.burst || flashTex(), color: WEAPONS[key].color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  fl.position.set(0, 0.03, (m.userData.muzzleZ ?? -0.35) - 0.08);
  fl.scale.setScalar(0.45); fl.visible = false;
  a.gunHolder.add(fl);
  a.gunFlash = fl;
}

function makeNameTag(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '700 34px system-ui, sans-serif';
  const w = Math.min(250, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(15,18,30,0.7)';
  roundRect(g, 128 - w / 2, 8, w, 46, 14); g.fill();
  g.fillStyle = color; g.fillRect(128 - w / 2 + 10, 24, 6, 14);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 131, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.own = true;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true }));
  s.scale.set(1.3, 0.325, 1);
  return s;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// low-poly guns, used both in your hands and on other players
export function makeGunModel(key, first) {
  const w = WEAPONS[key];
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: '#2d3142', roughness: 0.45, metalness: 0.3, flatShading: true });
  const light = new THREE.MeshStandardMaterial({ color: '#e9ecf2', roughness: 0.5, flatShading: true });
  const acc = new THREE.MeshStandardMaterial({ color: w.color, emissive: w.color, emissiveIntensity: 0.5, roughness: 0.4 });
  const box = (sx, sy, sz, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); g.add(b); return b; };
  let muzzleZ = -0.5;
  if (key === 'rifle') {
    box(0.08, 0.11, 0.55, 0, 0, -0.1, body); box(0.09, 0.05, 0.4, 0, 0.075, -0.12, light);
    box(0.04, 0.04, 0.25, 0, 0.01, -0.48, body); box(0.06, 0.16, 0.07, 0, -0.11, -0.05, body);
    box(0.05, 0.12, 0.08, 0, -0.1, 0.12, light); box(0.1, 0.02, 0.32, 0, 0.0, -0.12, acc);
    box(0.07, 0.1, 0.18, 0, 0.02, 0.24, body); muzzleZ = -0.62;
  } else if (key === 'smg') {
    box(0.08, 0.12, 0.38, 0, 0, -0.06, light); box(0.035, 0.035, 0.18, 0, 0.02, -0.33, body);
    box(0.05, 0.2, 0.06, 0, -0.15, -0.12, body); box(0.05, 0.1, 0.07, 0, -0.1, 0.08, body);
    box(0.09, 0.03, 0.2, 0, 0.075, -0.05, acc); muzzleZ = -0.43;
  } else if (key === 'scatter') {
    box(0.13, 0.13, 0.5, 0, 0, -0.12, body); box(0.12, 0.08, 0.3, 0, -0.09, -0.25, light);
    box(0.06, 0.06, 0.1, -0.03, 0.03, -0.42, body); box(0.06, 0.06, 0.1, 0.03, 0.03, -0.42, body);
    box(0.06, 0.13, 0.08, 0, -0.1, 0.1, body); box(0.14, 0.03, 0.2, 0, 0.08, -0.05, acc); muzzleZ = -0.5;
  } else if (key === 'rail') {
    box(0.07, 0.1, 0.75, 0, 0, -0.2, body); box(0.03, 0.03, 0.3, 0, 0.01, -0.7, light);
    box(0.06, 0.06, 0.26, 0, 0.1, -0.14, body); box(0.075, 0.075, 0.02, 0, 0.1, -0.28, acc);
    box(0.05, 0.13, 0.07, 0, -0.1, 0.02, body); box(0.08, 0.1, 0.22, 0, -0.01, 0.24, light);
    box(0.09, 0.02, 0.5, 0, -0.06, -0.3, acc); muzzleZ = -0.86;
  } else {
    box(0.07, 0.1, 0.3, 0, 0, -0.05, light); box(0.05, 0.05, 0.08, 0, 0.0, -0.24, body);
    box(0.06, 0.16, 0.08, 0, -0.12, 0.05, body); box(0.08, 0.03, 0.22, 0, 0.06, -0.05, acc); muzzleZ = -0.3;
  }
  if (first) {
    // arms holding the gun
    const sleeve = new THREE.MeshStandardMaterial({ color: '#3c4458', roughness: 0.7, flatShading: true });
    const glove = new THREE.MeshStandardMaterial({ color: '#1e222c', roughness: 0.6, flatShading: true });
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.4), sleeve); arm.position.set(0.04, -0.12, 0.3); arm.rotation.x = 0.25; g.add(arm);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.1), glove); hand.position.set(0.0, -0.08, 0.1); g.add(hand);
    const arm2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.45), sleeve); arm2.position.set(-0.16, -0.14, -0.05); arm2.rotation.set(0.2, -0.5, 0); g.add(arm2);
    const hand2 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.1), glove); hand2.position.set(-0.03, -0.07, -0.22); g.add(hand2);
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ map: flashTex(), color: w.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    flash.position.set(0, 0.01, muzzleZ - 0.06);
    flash.visible = false;
    g.add(flash);
    g.userData.flash = flash;
  }
  g.userData.muzzleZ = muzzleZ;
  return g;
}

let _flashTex = null;
function flashTex() {
  if (_flashTex) return _flashTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,240,200,0.8)'); gr.addColorStop(1, 'rgba(255,200,100,0)');
  g.fillStyle = gr;
  g.beginPath();
  for (let k = 0; k < 16; k++) { const r = k % 2 ? 12 : 32; const a = (k / 16) * Math.PI * 2; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
  g.fill();
  _flashTex = new THREE.CanvasTexture(c);
  return _flashTex;
}

function disposeTree(o) {
  o.traverse((c) => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => { if (m.map && m.map.userData.own) m.map.dispose(); m.dispose(); });
  });
}
