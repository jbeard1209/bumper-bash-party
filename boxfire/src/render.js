// Everything you see: the arena, sky, soldiers, your gun and hands, shots and particles.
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
import { A } from './assets.js';
import { THEMES, surfaceMaterials, buildArena, buildSurroundings } from './world.js';
import { makeGun } from './guns.js';
import { makeSoldier, poseSoldier } from './soldier.js';
import { BOT_STYLES } from './bots.js';
import { leanOffset, LEAN_DIST } from './physics.js';

export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const LOW = isTouch || (navigator.hardwareConcurrency || 8) <= 4;
export const QUALITY = ['low', 'medium', 'high'];
// medium is the default on computers: it looks close to high and costs far less
export function defaultQuality() { const q = localStorage.getItem('bf_quality2'); return QUALITY.includes(q) ? q : (LOW ? 'low' : 'medium'); }
const PIXEL_CAP = { low: 1, medium: 1.25, high: 1.5 };
const SHADOW_EVERY = { low: 3, medium: 2, high: 1 };

// filmic grade: gentle contrast, slightly cool shadows, vignette, red edges when hurt
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vig: { value: 0.28 }, sat: { value: 0.95 }, hurt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vig; uniform float sat; uniform float hurt; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.299,0.587,0.114));
      c.rgb = mix(vec3(l), c.rgb, sat);
      c.rgb = (c.rgb - 0.5) * 1.06 + 0.5;
      c.rgb += vec3(-0.012, 0.0, 0.014) * (1.0 - l); // cooler shadows, warmer highlights
      vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.25, length(d * vec2(1.1, 1.0)));
      c.rgb *= mix(1.0 - vig, 1.0, v);
      c.rgb = mix(c.rgb, c.rgb * vec3(1.0, 0.55, 0.55) + vec3(0.12, 0.0, 0.0), hurt * (1.0 - v));
      gl_FragColor = c; }`,
};

export class Renderer {
  constructor(container) {
    this.r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.shadowMap.autoUpdate = false; // the arena never moves: redraw shadows every few frames only
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 1.0;
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.autoClear = false;
    container.appendChild(this.r.domElement);
    this.canvas = this.r.domElement;
    guardContext(this.canvas, { onRestore: () => { this.envs = null; this.pmrem = null; this.skies = null; if (this.map) this.setupSky(this.map); } });
    this.aniso = Math.min(8, this.r.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(80, 1, 0.05, 700);
    this.baseFov = 80;
    // gun and hands drawn in their own pass so they never poke through walls
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(58, 1, 0.03, 10);
    this.vmHemi = new THREE.HemisphereLight('#ffffff', '#555a60', 0.9);
    this.vmSun = new THREE.DirectionalLight('#ffffff', 1.4); this.vmSun.position.set(1, 2, 1.5);
    this.vmScene.add(this.vmHemi, this.vmSun);

    this.avatars = new Map();
    this.tracers = [];
    this.nadeMeshes = new Map();
    this.booms = [];
    this.fx = [];
    this.shells = [];
    this.shake = 0;
    this.frameN = 0;
    this.initParticles();
    this.initDecals();
    // one light that flashes when anyone fires (always in the scene so shaders never recompile)
    this.muzzleLight = new THREE.PointLight('#ffc98a', 0, 10, 2);
    this.scene.add(this.muzzleLight);
    this.setQuality(defaultQuality());
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  setQuality(q) {
    if (!QUALITY.includes(q)) q = 'medium';
    this.quality = q;
    localStorage.setItem('bf_quality2', q);
    this.r.setPixelRatio(Math.min(devicePixelRatio, PIXEL_CAP[q]));
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    this.ao = null; this.bloom = null; this.grade = null;
    if (q !== 'low') {
      const c = new EffectComposer(this.r);
      c.addPass(new RenderPass(this.scene, this.camera));
      if (q === 'high') {
        const ao = new GTAOPass(this.scene, this.camera, Math.round(innerWidth / 2), Math.round(innerHeight / 2));
        ao.blendIntensity = 0.7;
        ao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: 8 });
        const set = ao.setSize.bind(ao); ao.setSize = (w, h) => set(Math.round(w / 2), Math.round(h / 2)); // half-res AO
        c.addPass(ao);
        this.ao = ao;
      }
      const vm = new RenderPass(this.vmScene, this.vmCamera);
      vm.clear = false; vm.clearDepth = true;
      c.addPass(vm);
      this.vmPass = vm;
      this.bloom = new UnrealBloomPass(new THREE.Vector2(Math.round(innerWidth / 2), Math.round(innerHeight / 2)), 0.22, 0.4, 0.92);
      c.addPass(this.bloom);
      c.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader);
      c.addPass(this.grade);
      c.addPass(q === 'high' ? new SMAAPass() : new FXAAPass());
      this.composer = c;
    }
    const sz = q === 'low' ? 1024 : 2048;
    if (this.sun && this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    this.r.shadowMap.needsUpdate = true;
    if (this.theme) this.applyTheme();
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.compact = Math.min(w, h) < 500;
    this.r.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h; this.vmCamera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- world
  setupSky(map) {
    const th = this.theme;
    const hdr = A.hdr[th.sky] || A.hdr.day;
    if (!hdr) { this.scene.background = new THREE.Color(th.fog[0]); return; }
    if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(this.r);
    if (!this.envs) this.envs = {};
    if (!this.envs[th.sky]) this.envs[th.sky] = this.pmrem.fromEquirectangular(hdr).texture;
    this.scene.environment = this.envs[th.sky];
    this.vmScene.environment = this.envs[th.sky];
    // the real sky photo, with the sun's hotspot rolled off so looking at it doesn't blind you
    if (!this.skies) this.skies = {};
    if (!this.skies[th.sky]) this.skies[th.sky] = softSky(hdr);
    this.scene.background = this.skies[th.sky];
    void map;
  }
  applyTheme() {
    const th = this.theme;
    this.scene.environmentIntensity = th.envI;
    this.scene.backgroundIntensity = th.bgI;
    this.vmScene.environmentIntensity = Math.max(0.5, th.envI * 0.9);
    this.r.toneMappingExposure = th.exposure;
    this.vmHemi.intensity = th.sky === 'night' ? 0.5 : 0.8;
    this.vmSun.intensity = th.sky === 'night' ? 0.6 : 1.3;
    if (this.bloom) {
      this.bloom.strength = th.sky === 'night' ? 0.55 : 0.12; this.bloom.threshold = th.sky === 'night' ? 0.92 : 1.05;
      // in daylight the glow is barely visible, so on Medium skip its ~12 blur passes entirely
      this.bloom.enabled = th.sky === 'night' || this.quality === 'high';
    }
  }

  buildWorld(map) {
    if (this.world) { this.scene.remove(this.world); disposeTree(this.world); }
    for (const a of this.avatars.values()) { this.scene.remove(a.g); disposeTree(a.g); } // name tags and bone textures leaked every match
    this.avatars.clear();
    for (const d of this.decals) d.visible = false;
    const W = new THREE.Group();
    this.world = W;
    this.scene.add(W);
    this.map = map;
    const th = this.theme = THEMES[map.palName] || THEMES.sunbaked;
    this.scene.fog = new THREE.FogExp2(th.fog[0], th.fog[1]);
    this.setupSky(map);
    this.applyTheme();

    const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]);
    W.add(hemi);
    const sun = new THREE.DirectionalLight(th.sun[0], th.sun[1]);
    const sd = new THREE.Vector3(...th.sun[2]).normalize();
    const cx = map.width / 2, cz = map.depth / 2;
    const S = Math.max(map.width, map.depth) * 0.58;
    sun.position.set(cx + sd.x * 120, sd.y * 120, cz + sd.z * 120);
    sun.target.position.set(cx, 0, cz);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 20, far: 300 });
    const sz = this.quality === 'low' ? 1024 : 2048;
    sun.shadow.mapSize.set(sz, sz);
    sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
    W.add(sun, sun.target);
    this.sun = sun;
    // where a standing soldier's shadow falls, relative to their feet (for shadow culling)
    const len = Math.min(10, 1.9 * Math.hypot(sd.x, sd.z) / Math.max(0.15, sd.y));
    const hl = Math.hypot(sd.x, sd.z) || 1;
    this.shadowReach = { x: -sd.x / hl * len, z: -sd.z / hl * len, len };

    const mats = surfaceMaterials(this.aniso);
    const geos = buildArena(map, th);
    for (const [k, geo] of Object.entries(geos)) {
      if (!geo) continue;
      const m = new THREE.Mesh(geo, mats[k] || mats.concrete);
      m.castShadow = k !== 'neon' && k !== 'glass';
      m.receiveShadow = k !== 'neon';
      m.matrixAutoUpdate = false;
      W.add(m);
    }
    W.add(buildSurroundings(map, th, mats));

    // pickups
    this.pickupMeshes = map.pickups.map((p) => {
      const m = makePickup(p.type);
      m.position.set(p.x, p.y + 0.9, p.z);
      m.userData.baseY = p.y + 0.9;
      W.add(m);
      return m;
    });
    // launch pads: a recessed plate with a soft glowing ring
    const padRing = new THREE.MeshBasicMaterial({ color: '#7fe6ff', toneMapped: false, transparent: true, opacity: 0.85 });
    this.padArrows = [];
    for (let i = 0; i < map.W * map.D; i++) if (map.pad[i]) {
      const x = (i % map.W + 0.5) * CELL, z = (((i / map.W) | 0) + 0.5) * CELL;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 40), padRing);
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, map.h[i] + 0.03, z);
      W.add(ring);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.35, 4), new THREE.MeshBasicMaterial({ color: '#bff3ff', transparent: true, opacity: 0.6, toneMapped: false, depthWrite: false }));
      arrow.position.set(x, map.h[i] + 0.7, z); arrow.userData.y0 = map.h[i] + 0.3;
      W.add(arrow); this.padArrows.push(arrow);
    }
    // zone marker (Hill Hold, Defuse site). Dec 26: the owner could not tell where the zone was (it was a thin
    // ring and a nearly invisible column). Now: a glowing filled floor, a bright edge, a wall of light round it,
    // and a beam into the sky that shows over every wall, all in the colour of who holds it.
    this.hill = new THREE.Group();
    const zm = (o, side = THREE.FrontSide) => { const m = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: o, toneMapped: false, depthWrite: false, side }); m.forceSinglePass = true; return m; };
    this.hillRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), zm(0.95));
    this.hillRing.rotation.x = -Math.PI / 2; this.hillRing.position.y = 0.08;
    this.hillDisc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), zm(0.3));
    this.hillDisc.rotation.x = -Math.PI / 2; this.hillDisc.position.y = 0.06;
    this.hillCol = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 6, 48, 1, true), zm(0.16, THREE.DoubleSide));
    this.hillCol.position.y = 0.5;
    this.hillBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 40, 8, 1, true), zm(0.6));
    this.hillBeam.position.y = 20;
    this.hill.add(this.hillDisc, this.hillRing, this.hillCol, this.hillBeam);
    // where the zone goes next (shown for the last seconds before it moves): a pale ring and beam
    this.hillNext = new THREE.Group();
    const nr = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 64), zm(0.7)); nr.rotation.x = -Math.PI / 2; nr.position.y = 0.08;
    const nb = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 40, 8, 1, true), zm(0.35)); nb.position.y = 20;
    this.hillNext.add(nr, nb); this.hillNext.visible = false; this.hillNextParts = [nr, nb];
    W.add(this.hillNext);
    this.hill.visible = false;
    W.add(this.hill);
    this.r.shadowMap.needsUpdate = true;
    this.warmPools(); // grenade + explosion shaders compile now, with everything else
    this.warm = 3; // compile shaders on the next frames, before the action starts (avatars arrive a frame later)
  }

  // Showdown storm: a tall violet wall at the edge of the safe circle (one cheap open cylinder)
  setStorm(st) {
    if (!st) { if (this.storm) this.storm.visible = false; return; }
    if (!this.storm || this.storm.parent !== this.world) {
      const c = document.createElement('canvas'); c.width = 4; c.height = 128;
      const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, 'rgba(190,90,255,0)'); gr.addColorStop(0.55, 'rgba(190,90,255,0.35)'); gr.addColorStop(1, 'rgba(230,140,255,0.75)');
      x.fillStyle = gr; x.fillRect(0, 0, 4, 128);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, forceSinglePass: true, fog: false });
      this.storm = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 24, 96, 1, true), m);
      this.storm.renderOrder = 5;
      this.world.add(this.storm);
    }
    this.storm.visible = st.r > 0.5;
    this.storm.position.set(st.x, 10, st.z);
    this.storm.scale.set(Math.max(0.5, st.r), 1, Math.max(0.5, st.r));
  }

  setHill(h, color, next = null) {
    if (this.hillNext) {
      this.hillNext.visible = !!next;
      if (next) { this.hillNext.position.set(next.x, next.y, next.z); this.hillNext.scale.set(next.r, 1, next.r); }
    }
    if (!h) { this.hill.visible = false; return; }
    this.hill.visible = true;
    this.hill.position.set(h.x, h.y, h.z);
    this.hill.scale.set(h.r, 1, h.r);
    if (color !== this.hillColorNow) { this.hillColorNow = color; for (const m of [this.hillRing, this.hillDisc, this.hillCol, this.hillBeam]) m.material.color.set(color); }
  }

  // ---------------------------------------------------------------- soldiers
  avatar(p) {
    let a = this.avatars.get(p.id);
    if (!a) {
      a = makeSoldierAvatar(p) || makeBlockAvatar(p);
      Object.assign(a, { vx: 0, vy: 0, vz: 0, air: 0, recoil: 0, mflash: 0, deadT: 0, seed: (p.id * 2.39) % 6.28, crownY: a.crown.position.y, wasAlive: false, crouchK: 0, adsK: 0 });
      this.avatars.set(p.id, a); this.scene.add(a.g);
    }
    return a;
  }
  removeAvatar(id) { const a = this.avatars.get(id); if (a) { this.scene.remove(a.g); disposeTree(a.g); this.avatars.delete(id); } }

  updateAvatar(p, dt, t, showTag) {
    const a = this.avatar(p);
    if (p.alive && !a.wasAlive) { a.deadT = 0; a.g.rotation.x = 0; a.g.rotation.z = 0; a.py = undefined; }
    if (!p.alive && a.wasAlive) {
      a.deadT = 0.0001; a.fallYaw = p.yaw; a.fallDir = Math.random() < 0.5 ? 1 : -1;
      // a body is not a target: drop the enemy red at once, so nobody keeps shooting at it
      if (a.soldier && a.enemyOn) { a.soldier.setEnemy(false); a.enemyOn = false; }
    }
    a.wasAlive = p.alive;
    const showSelf = this.celebrate && this.celebrate.has(p.id);
    const mine = p.isMe && !this.endCam;
    // a fallen soldier stays down for a moment, then sinks away
    if (!p.alive) {
      if (a.deadT <= 0 || a.deadT > 3 || mine) { a.g.visible = false; return; }
      a.deadT += dt;
      const k = Math.min(1, a.deadT / 0.4);
      const ease = 1 - (1 - k) * (1 - k); // drops at once instead of standing a moment first
      a.g.visible = true;
      a.g.rotation.set(-ease * 1.45 * (a.fallDir > 0 ? 1 : 0.9), a.fallYaw, ease * 0.25 * a.fallDir, 'YXZ');
      a.g.position.y = (a.baseY ?? p.y) + ease * 0.05 - Math.max(0, a.deadT - 2.2) * 0.9;
      a.crown.visible = false; a.tag.visible = false; if (a.bounty) a.bounty.visible = false; a.boost.visible = false; if (a.shieldM) a.shieldM.visible = false; if (a.xray) a.xray.visible = false; if (a.glint) a.glint.visible = false; if (a.ghost && a.ghostOn) { a.ghostOn = false; a.ghost.visible = false; if (a.soldier) a.soldier.root.visible = true; if (a.gun) a.gun.visible = true; }
      return;
    }
    a.g.visible = !mine;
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
    a.recoil = Math.max(0, a.recoil - dt * 9);
    a.mflash = Math.max(0, a.mflash - dt);
    a.g.position.set(p.x, p.y, p.z); a.baseY = p.y;
    // lean: the whole soldier tips sideways from the feet, as far as the wall beside them allows
    let leanT = 0;
    if (p.lean && this.map && p.body) { const lo = leanOffset(this.map, p); leanT = Math.sign(p.lean) * Math.hypot(lo[0], lo[1]) / LEAN_DIST; }
    a.leanK = (a.leanK || 0) + (leanT - (a.leanK || 0)) * Math.min(1, dt * 12);
    a.g.rotation.set(0, p.yaw, -a.leanK * 0.26);
    const sp = Math.hypot(a.vx, a.vz);
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    const fwdV = -s * a.vx - c * a.vz, sideV = c * a.vx - s * a.vz;
    a.crouchK += ((p.crouch ? 1 : 0) - a.crouchK) * Math.min(1, dt * 12);
    a.adsK += ((p.ads ? 1 : 0) - a.adsK) * Math.min(1, dt * 10);
    if (a.weapon !== p.weapon) setAvatarGun(a, p.weapon);
    let pitch = p.pitch;
    if (this.endCam && !showSelf) pitch = -0.6; // defeated: gun lowered
    if (this.endCam && showSelf) pitch = 0.9 + Math.sin(t * 5 + a.seed) * 0.3; // winners raise their guns
    // where the gun sits: shoulder height, swinging with aim pitch; pulled to the cheek when aiming
    if (a.soldier) {
      const shoulderY = 1.43 - a.crouchK * 0.52;
      a.armPivot.position.set(0, shoulderY, 0);
      a.armPivot.rotation.x = pitch;
      const u = a.gun ? a.gun.userData : null;
      if (u) {
        const ads = a.adsK;
        const px = u.pistol ? 0.05 : 0.13, pz = u.pistol ? -0.42 : -0.2;
        a.gun.position.set(px * (1 - ads * 0.7) - u.grip[0], -0.07 + ads * 0.06 - u.grip[1] - (u.pistol ? 0.02 : 0), pz - u.grip[2] + a.recoil * 0.04);
      }
      const reload = p.reloadK !== undefined ? p.reloadK : p.reloadT > 0 ? 1 - p.reloadT / WEAPONS[p.weapon].reload : 0;
      poseSoldier(a.soldier, { speed: sp, fwd: sp > 0.5 ? fwdV / sp : 1, side: sp > 0.5 ? sideV / sp : 0, crouch: a.crouchK, pitch: -pitch, air: a.air, reload, flinch: a.flash, dt }, a.gun);
    }
    if (a.gunFlash) { a.gunFlash.visible = a.mflash > 0; if (a.gunFlash.visible) { a.gunFlash.material.rotation = Math.random() * 3; a.gunFlash.scale.setScalar(0.35 + Math.random() * 0.25); } }
    if (this.endCam && showSelf) a.g.position.y += Math.abs(Math.sin(t * 6 + a.seed)) * 0.25;
    a.crown.visible = !!p.leader;
    a.crown.rotation.y = t * 2;
    a.crown.position.y = a.crownY + (a.tagLift || 0) + Math.sin(t * 3) * 0.06;
    a.boost.visible = !!p.overdrive;
    if (a.boost.visible) { a.boost.rotation.y = -t * 4; a.boost.position.y = 0.15 + (Math.sin(t * 5) * 0.5 + 0.5) * 1.6; }
    if (a.shieldM) { a.shieldM.visible = p.spawnShield > 0; if (a.shieldM.visible) { a.shieldM.material.opacity = 0.1 + Math.sin(t * 12) * 0.04; a.shieldM.rotation.y = t; } }
    // a teammate's tag is the name only (their bot style under it was clutter right where you look)
    const tsub = p.mateOfMe ? null : botSub(p);
    const tk = `${p.name}|${p.color}|${tsub ? p.style + '|' + p.skill : ''}`;
    if (a.tagKey !== tk) { // name, colour, side or bot style changed (a guest learns a bot's style from the first update)
      if (a.tagKey !== undefined || !tsub !== !botSub(p)) { const old = a.tag, nt = makeNameTag(p.name, p.color, tsub); nt.position.copy(old.position); old.parent.add(nt); old.parent.remove(old); old.material.map.dispose(); old.material.dispose(); a.tag = nt; }
      a.tagKey = tk; a.tagLift = tsub ? 0.15 : 0;
    }
    a.tag.visible = showTag && !this.endCam;
    a.tag.position.y = 2.2 - a.crouchK * 0.5;
    if (a.xray) {
      const kind = this.endCam ? 0 : p.markedForMe ? 2 : p.mateOfMe ? 1 : 0;
      a.xray.visible = kind > 0;
      if (kind && a.xrayKind !== kind) { a.xrayKind = kind; a.xray.material = xrayMat(kind === 2 ? '#ff3b4e' : '#4da3ff'); }
      if (kind) { a.xray.scale.y = 1 - a.crouchK * 0.28; a.xray.position.y = 0.92 - a.crouchK * 0.26; }
    }
    if (a.bounty) {
      const n = p.bounty || 1;
      a.bounty.visible = n >= 2 && !this.endCam;
      if (a.bounty.visible) { if (a.bountyN !== n) { a.bountyN = n; a.bounty.material = bountyMat(n); } a.bounty.position.y = (p.leader ? 2.78 : 2.5) + (a.tagLift || 0) - a.crouchK * 0.52; }
    }
    if (a.teamColor !== p.color) { a.teamColor = p.color; a.setColor(p.color); a.enemyOn = undefined; }
    const foe = !!p.enemyOfMe && !this.endCam;
    if (a.enemyOn !== foe && a.soldier) { a.enemyOn = foe; a.soldier.setEnemy(foe); a.glowStep = -1; }
    const cp = this.camera.position, camD = Math.hypot(p.x - cp.x, p.z - cp.z);
    // far enemies are only a few pixels tall, so their red glows harder the further off they are (in steps,
    // so the material is only touched when the step changes)
    if (foe && a.soldier) { const st = Math.max(0, Math.min(5, Math.floor((camD - 10) / 7))); if (st !== a.glowStep) { a.glowStep = st; a.soldier.setGlow(1 + st * 0.32); } }
    // a teammate right in front of you would fill the screen: up close they turn into a faint blue shape
    if (a.ghost) {
      const near = !!p.mateOfMe && !this.endCam && camD < MATE_FADE;
      if (near !== a.ghostOn) { a.ghostOn = near; a.ghost.visible = near; if (a.soldier) a.soldier.root.visible = !near; if (a.gun) a.gun.visible = !near; }
      if (near) { a.ghost.scale.y = 1 - a.crouchK * 0.28; a.ghost.position.y = 0.92 - a.crouchK * 0.26; a.tag.visible = false; }
    }
    // an enemy looking down a rail scope: the lens glints, so you know which way the danger is
    if (a.glint) {
      const on = foe && p.weapon === 'rail' && !!(p.ads || p.scoping);
      a.glint.visible = on;
      if (on) { a.glint.position.y = 1.55 - a.crouchK * 0.5; const k = 0.75 + Math.sin(t * 9 + a.seed) * 0.25; a.glint.scale.set(0.05 * k, 0.05 * k, 1); }
    }
    const f0 = a.flash;
    a.flash = Math.max(0, a.flash - dt * 6);
    if (f0 > 0 || a.flash > 0) for (const m of a.mats) m.emissive.setRGB(a.flash * 0.6, a.flash * 0.08, a.flash * 0.05);
    if (a.soldier && f0 > 0 && a.flash <= 0) { a.setColor(p.color); a.enemyOn = undefined; }
  }
  avatarFired(id) { const a = this.avatars.get(id); if (a) { a.recoil = 1; a.mflash = 0.05; } }
  spawnBeam(x, y, z, color) { this.shockwave(x, y, z, color, 2.5, 0.5); }
  shockwave(x, y, z, color, size = 4, life = 0.45) {
    // pooled: a new mesh + material per ring/spark made three.js set up a fresh material on every hit
    this.ringPool = this.ringPool || [];
    let ring = this.ringPool.pop();
    if (!ring) {
      if (!this.ringGeo) this.ringGeo = new THREE.RingGeometry(0.75, 1, 40);
      ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
      ring.rotation.x = -Math.PI / 2;
      this.scene.add(ring);
    }
    ring.material.color.set(color); ring.material.opacity = 1; ring.visible = true;
    ring.position.set(x, y + 0.08, z);
    this.fx.push({ kind: 'ring', ring, t: 0, life, size });
  }
  impact(x, y, z, color) {
    if (!this.sparkTex) this.sparkTex = A.sprites.burst || flashTex();
    this.sparkPool = this.sparkPool || [];
    let sp = this.sparkPool.pop();
    if (!sp) {
      if (this.fx.length > 80) return;
      sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sparkTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.scene.add(sp);
    }
    sp.material.color.set(color || '#ffd8a0'); sp.material.opacity = 1; sp.visible = true;
    sp.position.set(x, y, z); sp.scale.setScalar(0.28);
    sp.material.rotation = Math.random() * 6;
    this.fx.push({ kind: 'spark', sp, t: 0, life: 0.08 });
  }
  // bullet hitting a wall: sparks, a puff of dust and a hole that stays for a while
  wallHit(x, y, z, n) {
    this.impact(x, y, z, '#ffd2a0');
    this.burst(x, y, z, ['#d9d4c7', '#a8a296', '#ffe0a8'], 5, { speed: 1.6, size: 0.035, life: 0.4, up: 0.8, grav: 9 });
    if (n) this.decal(x, y, z, n);
  }
  collect(x, y, z, color) {
    this.shockwave(x, y, z, color, 2.5, 0.4);
    this.burst(x, y + 0.8, z, [color, '#ffffff'], 10, { speed: 2, size: 0.05, life: 0.5, up: 2, grav: 6 });
  }
  updateFx(dt) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt;
      const k = Math.min(1, f.t / f.life);
      if (f.kind === 'ring') { f.ring.scale.setScalar(0.3 + k * f.size); f.ring.material.opacity = 1 - k; }
      if (f.kind === 'spark') { f.sp.scale.setScalar(0.28 + k * 0.3); f.sp.material.opacity = 1 - k; }
      // Free only the ring's geometry. Disposing the materials released their shader program
      // whenever no other spark or ring was on screen, so the next bullet impact compiled it
      // again: a shader compile on almost every hit, which Safari turns into a visible hitch.
      // Sprites share one geometry, so they need nothing freed.
      // finished rings and sparks are hidden and reused (pooled), never rebuilt or freed mid-match
      if (k >= 1) { if (f.ring) { f.ring.visible = false; this.ringPool.push(f.ring); } if (f.sp) { f.sp.visible = false; this.sparkPool.push(f.sp); } this.fx.splice(i, 1); }
    }
  }
  hitFlash(id) { const a = this.avatars.get(id); if (a) a.flash = 1; }

  // ---------------------------------------------------------------- viewmodel (your gun and hands)
  setViewWeapon(key) {
    if (this.vmKey === key) return;
    this.vmKey = key;
    if (this.vm) { this.vmScene.remove(this.vm); disposeTree(this.vm, true); }
    const gun = makeGun(key, { shadows: false, fp: true });
    const tex = A.sprites.burst || flashTex();
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ map: tex, color: '#ffc27a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    flash.position.set(0, gun.userData.sight[1] - (gun.userData.rise || 0) - (gun.userData.scope ? 0.07 : gun.userData.pistol ? 0.03 : 0.075), gun.userData.muzzleZ - 0.04);
    flash.visible = false;
    gun.add(flash);
    gun.userData.flash = flash;
    gun.userData.magM = gun.getObjectByName('mag') || null;
    gun.userData.armL = gun.getObjectByName('leftArm') || null;
    this.vm = gun;
    this.vmScene.add(gun);
    this.vmSwitch = 1;
  }

  // ---------------------------------------------------------------- effects
  initParticles() {
    const N = 500;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    this.parts = new THREE.InstancedMesh(geo, mat, N);
    this.parts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parts.castShadow = false;
    this.parts.frustumCulled = false;
    this.pdata = [];
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) { this.pdata.push({ life: 0, max: 0 }); this.parts.setColorAt(i, new THREE.Color('#fff')); this.parts.setMatrixAt(i, zero); }
    this.pnext = 0;
    this.pactive = 0;
    this.scene.add(this.parts);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._c = new THREE.Color();
  }
  initDecals() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    gr.addColorStop(0, 'rgba(10,10,10,1)'); gr.addColorStop(0.25, 'rgba(25,22,20,0.95)'); gr.addColorStop(0.45, 'rgba(60,55,50,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const geo = new THREE.PlaneGeometry(0.14, 0.14);
    this.decals = [];
    for (let i = 0; i < 60; i++) { const m = new THREE.Mesh(geo, mat); m.visible = false; m.matrixAutoUpdate = false; this.scene.add(m); this.decals.push(m); }
    this.dnext = 0;
  }
  decal(x, y, z, n) {
    const m = this.decals[this.dnext]; this.dnext = (this.dnext + 1) % this.decals.length;
    m.position.set(x + n[0] * 0.01, y + n[1] * 0.01, z + n[2] * 0.01);
    m.lookAt(x + n[0], y + n[1], z + n[2]);
    m.rotateZ(Math.random() * 6);
    const s = 0.7 + Math.random() * 0.6; m.scale.set(s, s, 1);
    m.updateMatrix(); m.visible = true;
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
    this.pactive = this.pdata.length;
    this.parts.instanceColor.needsUpdate = true;
  }

  // a defeated soldier: dust and a spray of grit (the body itself falls over in updateAvatar)
  shatter(p) {
    this.burst(p.x, p.y + 1, p.z, ['#5a5550', '#8a8378', '#3a3633'], 14, { speed: 2.2, size: 0.06, life: 0.9, up: 1.5, grav: 12 });
    this.burst(p.x, p.y + 0.2, p.z, ['#b8ad9c', '#9c9284'], 10, { speed: 1.5, size: 0.22, life: 1.0, up: 0.6, grav: 1 });
  }

  tracer(from, to, color) {
    let t = this.tracers.find((x) => x.life <= 0);
    if (!t) {
      if (this.tracers.length > 40) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      t = { m, life: 0 };
      this.tracers.push(t);
      this.scene.add(m);
    }
    // a short bright streak that flies along the shot line
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    t.len = Math.hypot(dx, dy, dz);
    t.from = { ...from }; t.dir = { x: dx / t.len, y: dy / t.len, z: dz / t.len };
    t.m.lookAt(t.m.position.set(from.x, from.y, from.z).x + dx, from.y + dy, from.z + dz);
    t.m.material.color.set(color === 'rail' ? '#a8d8ff' : '#ffd29a');
    t.streak = color === 'rail' ? t.len : Math.min(4, t.len * 0.5);
    t.m.visible = true;
    t.life = color === 'rail' ? 0.25 : Math.min(0.12, t.len / 420 + 0.03); t.max = t.life;
  }

  updateEffects(dt, t) {
    const m = this._m, q = this._q, e = this._e, v = this._v, s = this._s;
    const map = this.map;
    if (this.pactive > 0) {
      let live = 0;
      for (let i = 0; i < this.pdata.length; i++) {
        const p = this.pdata[i];
        if (p.life <= 0) { if (p.max) { m.makeScale(0, 0, 0); this.parts.setMatrixAt(i, m); p.max = 0; } continue; }
        live++;
        p.life -= dt;
        p.vy -= p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (map) {
          const gh = map.h[Math.floor(p.z / CELL) * map.W + Math.floor(p.x / CELL)] ?? 0;
          if (p.y < gh + p.size / 2) { p.y = gh + p.size / 2; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; p.spin *= 0.5; }
        }
        p.rx += p.spin * dt; p.ry += p.spin * dt * 0.7;
        const k = Math.min(1, p.life / (p.max * 0.4));
        e.set(p.rx, p.ry, 0); q.setFromEuler(e);
        v.set(p.x, p.y, p.z); s.setScalar(p.size * k);
        m.compose(v, q, s);
        this.parts.setMatrixAt(i, m);
      }
      this.parts.instanceMatrix.needsUpdate = true;
      if (!live) this.pactive = 0;
    }
    for (const tr of this.tracers) {
      if (tr.life <= 0) { tr.m.visible = false; continue; }
      tr.life -= dt;
      const k = 1 - Math.max(0, tr.life) / tr.max; // 0..1 along the line
      const head = Math.min(tr.len, k * tr.len + tr.streak * 0.5);
      const tail = Math.max(0, head - tr.streak);
      const mid = (head + tail) / 2;
      tr.m.position.set(tr.from.x + tr.dir.x * mid, tr.from.y + tr.dir.y * mid, tr.from.z + tr.dir.z * mid);
      tr.m.scale.set(0.018, 0.018, Math.max(0.01, head - tail));
      tr.m.material.opacity = 0.9;
    }
    if (this.pickupMeshes) this.pickupMeshes.forEach((m, i) => { m.rotation.y = t * 1.2; m.position.y = m.userData.baseY + Math.sin(t * 2.4 + i) * 0.06; });
    if (this.padArrows) for (const a of this.padArrows) { const k = (t * 1.2) % 1; a.position.y = a.userData.y0 + k * 0.9; a.material.opacity = 0.6 * (1 - k); }
    this.updateNadesAndBooms(dt, t);
    this.updateFx(dt);
    this.updateShells(dt);
    if (this.hill && this.hill.visible) { const k = Math.sin(t * 3); this.hillCol.material.opacity = 0.16 + k * 0.05; this.hillDisc.material.opacity = 0.3 + k * 0.08; }
    if (this.hillNext && this.hillNext.visible) { const k = 0.5 + 0.5 * Math.sin(t * 6); this.hillNextParts[0].material.opacity = 0.35 + k * 0.5; this.hillNextParts[1].material.opacity = 0.2 + k * 0.3; }
  }

  setPickupVisible(i, v) { if (this.pickupMeshes && this.pickupMeshes[i]) this.pickupMeshes[i].visible = v; }

  // ---------------------------------------------------------------- frame
  // Compile every shader the match can need *now*, during the countdown, instead of the first time
  // something appears (first shot, first crown, first enemy helmet...). On a Mac, Safari stalls
  // for a moment on each new shader, which felt like random lag spikes mid-fight.
  //  - hidden things are briefly made visible, because compile() only looks at visible objects
  //  - with post-processing the scene is drawn into a render target, whose shader variants differ
  //    from the screen's, so compile against that target
  warmUp(cam) {
    if (!this.r.compile) return;
    if (!this.tracers.length) { this.tracer({ x: 0, y: -1000, z: 0 }, { x: 1, y: -1000, z: 0 }, 'bullet'); this.tracers[0].life = 0; this.tracers[0].m.visible = false; }
    if (!this.shells.length) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.03, 8), new THREE.MeshStandardMaterial({ color: '#c9a050', metalness: 0.9, roughness: 0.3 }));
      m.visible = false; this.vmScene.add(m); this.shells.push({ m, life: 0 });
    }
    if (!this.ringPool) this.shockwave(0, -1000, 0, '#ffffff', 1, 0.001); // so their shaders are ready too
    // a hidden stand-in soldier, kept for good: Bot Siege waves arrive mid-match, and the first
    // soldier on screen used to compile its skinned shaders right then (a hitch as the wave lands)
    if (!this.standby) {
      const sb = makeSoldierAvatar({ id: -1, name: '', color: '#888888' });
      if (sb) { setAvatarGun(sb, 'rifle'); sb.g.position.set(0, -1000, 0); sb.g.visible = false; sb.g.traverse((o) => { o.frustumCulled = false; }); this.scene.add(sb.g); this.standby = sb; }
    }
    if (!this.sparkPool) this.impact(0, -1000, 0);
    const hidden = [];
    const show = (o) => o.traverse((c) => { if (!c.visible) { hidden.push(c); c.visible = true; } });
    show(this.scene); show(this.vmScene);
    const prev = this.r.getRenderTarget();
    try {
      this.singlePass();
      if (this.composer) this.r.setRenderTarget(this.composer.renderTarget1);
      this.r.compile(this.scene, cam); this.r.compile(this.vmScene, this.vmCamera);
    } catch (e) { /* older browsers: shaders just compile on first use */ }
    finally { this.r.setRenderTarget(prev); for (const c of hidden) c.visible = false; }
  }

  // three.js draws a transparent double-sided material in two passes and marks it changed for each,
  // which re-derives its shader setup twice a frame. All of ours are flat (rings, sight glass,
  // decals), so one pass looks the same: switch that off wherever it shows up.
  singlePass() {
    const fix = (o) => { const m = o.material; if (!m) return; for (const x of Array.isArray(m) ? m : [m]) if (x.transparent && x.side === THREE.DoubleSide) x.forceSinglePass = true; };
    this.scene.traverse(fix); this.vmScene.traverse(fix);
  }

  render(view) {
    if (this.frameN % 30 === 0) this.singlePass();
    const cam = this.camera;
    cam.position.set(view.x, view.y, view.z);
    cam.rotation.set(view.pitch, view.yaw, view.roll || 0, 'YXZ');
    const fov = view.fov || this.baseFov;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (this.shake > 0) {
      const sk = this.shake * shakeScale();
      cam.position.x += (Math.random() - 0.5) * sk * 0.2;
      cam.position.y += (Math.random() - 0.5) * sk * 0.2;
      cam.rotation.z += (Math.random() - 0.5) * sk * 0.03;
      this.shake = Math.max(0, this.shake - 0.05);
    }
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - 3);
    if (this.vm) this.vm.visible = this.vm.visible && !!view.showGun;
    // shadows: the arena is still, so only refresh them every few frames for moving players
    this.frameN++;
    if (this.frameN % SHADOW_EVERY[this.quality] === 0 || this.warm > 0) { this.r.shadowMap.needsUpdate = true; this.cullShadows(cam); }
    // for the warm-up frames the stand-in soldier is drawn for real (so the shadow and ambient-occlusion
    // passes compile their versions too), shrunk to a speck sitting inside the camera's near plane: never seen
    if (this.standby) {
      const on = this.warm > 0;
      this.standby.g.visible = on;
      if (on) { this.standby.g.position.copy(cam.position); this.standby.g.scale.setScalar(0.004); }
    }
    if (this.warm > 0) { this.warm--; this.warmUp(cam); }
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

  // A soldier is the heaviest thing in the shadow pass (skinned, ~11k triangles). Only soldiers whose
  // shadow could land on screen draw into it: no visible change, much less work with 10 players.
  cullShadows(cam) {
    if (!this._fr) { this._fr = new THREE.Frustum(); this._pm = new THREE.Matrix4(); this._sph = new THREE.Sphere(); }
    cam.updateMatrixWorld();
    this._pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this._fr.setFromProjectionMatrix(this._pm);
    const sr = this.shadowReach || { x: 0, z: 0, len: 4 };
    for (const a of this.avatars.values()) {
      if (!a.casters) { a.casters = []; a.shadowOn = undefined; a.g.traverse((o) => { if (o.isMesh && (o.castShadow || o.userData.caster)) { o.userData.caster = true; a.casters.push(o); } }); }
      const p = a.g.position;
      this._sph.center.set(p.x + sr.x / 2, p.y + 1, p.z + sr.z / 2); this._sph.radius = 2.4 + sr.len / 2;
      const on = this._fr.intersectsSphere(this._sph);
      if (a.shadowOn !== on) { a.shadowOn = on; for (const o of a.casters) o.castShadow = on; }
    }
  }

  flashMuzzle(x, y, z) { this.muzzleLight.position.set(x, y, z); this.muzzleLight.intensity = 5 * flashScale(); }

  // ---------------------------------------------------------------- grenades & explosions
  // Grenades and explosions come from small pools that live for the whole session. Making and
  // disposing them per throw released their shaders, so every explosion compiled them again (a
  // hitch right when the screen is busiest). Idle pool items wait far below the map, where they're
  // culled for free but still get their shaders compiled during the load-time warm-up.
  warmPools() {
    if (this.nadePool) return;
    this.nadePool = []; this.boomPool = [];
    for (let i = 0; i < 3; i++) this.nadePool.push(this.makeNadeMesh());
    for (let i = 0; i < 3; i++) this.boomPool.push(this.makeBoom());
    this.makeAim();
  }
  // Grenade landing preview: a dotted green arc (your own aim visuals are green) and a ring on the
  // ground where it will burst. One instanced mesh, made once and parked under the map when not in use.
  makeAim() {
    const N = 26;
    const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshBasicMaterial({ color: '#4dff7a', toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false }), N);
    dots.frustumCulled = false; dots.count = 0; dots.renderOrder = 5;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.MeshBasicMaterial({ color: '#4dff7a', toneMapped: false, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(0.8, 32), new THREE.MeshBasicMaterial({ color: '#4dff7a', toneMapped: false, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = fill.rotation.x = -Math.PI / 2;
    ring.position.y = fill.position.y = -1000;
    this.scene.add(dots, ring, fill);
    this.aim = { dots, ring, fill, N, m: new THREE.Matrix4() };
  }
  // pts: [[x, y, z], ...] along the flight, end: where it bursts, r: how wide the knockout zone is. null hides it.
  setNadeAim(pts, end, r = 1.8) {
    if (!this.aim) { if (!pts) return; this.warmPools(); }
    const A = this.aim;
    if (!pts) { if (A.dots.count) { A.dots.count = 0; A.ring.position.y = A.fill.position.y = -1000; } return; }
    const n = Math.min(A.N, Math.max(2, pts.length - 1));
    for (let i = 0; i < n; i++) { const q = pts[Math.min(pts.length - 1, 1 + Math.round(i * (pts.length - 2) / (n - 1)))]; A.m.makeTranslation(q[0], q[1], q[2]); A.dots.setMatrixAt(i, A.m); }
    A.dots.count = n; A.dots.instanceMatrix.needsUpdate = true;
    A.ring.position.set(end[0], end[1] - 0.08, end[2]); A.fill.position.set(end[0], end[1] - 0.09, end[2]);
    A.ring.scale.setScalar(r); A.fill.scale.setScalar(r);
  }
  makeNadeMesh() {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.08, 4, 10), new THREE.MeshStandardMaterial({ color: '#3d4434', roughness: 0.6, metalness: 0.3 }));
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.008, 6, 16), new THREE.MeshBasicMaterial({ color: '#ff5d3d', toneMapped: false }));
    band.rotation.x = Math.PI / 2;
    g.add(ball, band);
    ball.castShadow = true;
    g.userData.band = band;
    g.position.y = -1000; g.userData.free = true;
    this.scene.add(g);
    return g;
  }
  makeBoom() {
    const flash = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshBasicMaterial({ color: '#ffcf8a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: '#d8d0c0', transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    flash.position.y = ring.position.y = -1000;
    this.scene.add(flash, ring);
    return { flash, ring, t: 0, free: true };
  }
  addNade(n) {
    this.warmPools();
    let g = this.nadePool.find((x) => x.userData.free);
    if (!g) { g = this.makeNadeMesh(); this.nadePool.push(g); }
    g.userData.free = false;
    this.nadeMeshes.set(n.id, { g, n });
  }
  explosion(x, y, z) {
    this.warmPools();
    let b = this.boomPool.find((o) => o.free);
    if (!b) { b = this.makeBoom(); this.boomPool.push(b); }
    b.free = false; b.t = 0;
    b.flash.position.set(x, y + 0.4, z); b.ring.position.set(x, y + 0.1, z);
    b.flash.scale.setScalar(0.5); b.ring.scale.setScalar(1);
    this.booms.push(b);
    this.burst(x, y + 0.3, z, ['#ffb35a', '#ff7a3d', '#3a3633'], 22, { speed: 7, size: 0.09, life: 0.7, up: 4 });
    this.burst(x, y + 0.3, z, ['#6d6860', '#8a847a', '#55514b'], 16, { speed: 2.5, size: 0.55, life: 1.6, up: 2.5, grav: 0.6 });
    this.muzzleLight.position.set(x, y + 1, z); this.muzzleLight.intensity = 40 * flashScale();
    const d = this.camera.position.distanceTo(_boomV.set(x, y, z));
    this.shake = Math.max(this.shake, Math.max(0, 1.2 - d / 14));
  }
  updateNadesAndBooms(dt) {
    for (const [id, o] of this.nadeMeshes) {
      if (o.n.done || o.n.t > 3) { o.g.position.set(0, -1000, 0); o.g.userData.free = true; this.nadeMeshes.delete(id); continue; }
      o.g.position.set(o.n.x, o.n.y, o.n.z);
      o.g.rotation.x += dt * 8; o.g.rotation.z += dt * 5;
      o.g.userData.band.material.color.set(Math.sin(o.n.t * (6 + o.n.t * 14)) > 0 ? '#ff3d2d' : '#331010');
    }
    for (let i = this.booms.length - 1; i >= 0; i--) {
      const b = this.booms[i]; b.t += dt;
      const k = b.t / 0.4;
      b.flash.scale.setScalar(0.5 + k * 3.5); b.flash.material.opacity = Math.max(0, 1 - k * 1.3);
      b.ring.scale.setScalar(1 + k * 7); b.ring.material.opacity = Math.max(0, 0.5 - k * 0.5);
      if (k >= 1) { b.flash.position.y = b.ring.position.y = -1000; b.free = true; this.booms.splice(i, 1); }
    }
  }

  // brass flicked out of the first-person gun
  ejectShell() {
    if (!this.vm || !this.vm.visible) return;
    let sh = this.shells.find((x) => x.life <= 0);
    if (!sh) {
      if (this.shells.length > 14) return;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.03, 8), new THREE.MeshStandardMaterial({ color: '#c9a050', metalness: 0.9, roughness: 0.3 }));
      this.vmScene.add(m);
      sh = { m, life: 0 }; this.shells.push(sh);
    }
    sh.m.position.set(this.vm.position.x + 0.03, this.vm.position.y + 0.06, this.vm.position.z + 0.05);
    sh.vx = 0.7 + Math.random() * 0.4; sh.vy = 0.8 + Math.random() * 0.4; sh.vz = 0.15 + Math.random() * 0.2;
    sh.rx = Math.random() * 20; sh.rz = Math.random() * 20;
    sh.life = 0.45; sh.m.visible = true;
  }
  updateShells(dt) {
    for (const sh of this.shells) {
      if (sh.life <= 0) { sh.m.visible = false; continue; }
      sh.life -= dt; sh.vy -= 4.5 * dt;
      sh.m.position.x += sh.vx * dt; sh.m.position.y += sh.vy * dt; sh.m.position.z += sh.vz * dt;
      sh.m.rotation.x += sh.rx * dt; sh.m.rotation.z += sh.rz * dt;
    }
  }

  // gun sway / bob / recoil / reload / aim-down-sights
  // first-person reload: the old mag drops away, the left hand fetches a new one from the belt,
  // seats it, and returns to the front grip (guns without a mag just get the hand motion)
  reloadPose(u, r) {
    const arm = u.armL, mag = u.magM;
    if (!arm) return;
    if (r <= 0) { arm.position.set(0, 0, 0); arm.rotation.set(0, 0, 0); if (mag) { mag.position.set(0, 0, 0); mag.rotation.set(0, 0, 0); mag.visible = true; } return; }
    const fore = u.fore, mc = u.magC || [fore[0], fore[1] - 0.1, fore[2] + 0.1];
    const Mx = mc[0] - fore[0] - 0.01, My = mc[1] - fore[1] - 0.07, Mz = mc[2] - fore[2] + 0.01; // hand under the mag
    const Dx = -0.08, Dy = -0.38, Dz = 0.18; // down at the belt, out of view
    let ax, ay, az;
    if (r < 0.15) { ax = ay = az = 0; }
    else if (r < 0.38) { const e = smooth(0.15, 0.38, r); ax = Dx * e; ay = Dy * e; az = Dz * e; }
    else if (r < 0.66) { const e = smooth(0.38, 0.66, r); ax = Dx + (Mx - Dx) * e; ay = Dy + (My - Dy) * e; az = Dz + (Mz - Dz) * e; }
    else if (r < 0.76) { ax = Mx; ay = My; az = Mz; }
    else { const e = smooth(0.76, 0.94, r); ax = Mx * (1 - e); ay = My * (1 - e); az = Mz * (1 - e); }
    arm.position.set(ax, ay, az);
    arm.rotation.set(0, 0, (r > 0.15 && r < 0.9) ? -0.25 * Math.sin((r - 0.15) / 0.75 * Math.PI) : 0);
    if (!mag) return;
    if (r < 0.12) { mag.visible = true; mag.position.set(0, 0, 0); mag.rotation.set(0, 0, 0); }
    else if (r < 0.32) { const t = (r - 0.12) / 0.2; mag.visible = true; mag.position.set(0.01 * t, -0.5 * t * t - 0.02 * t, 0.03 * t); mag.rotation.set(0.6 * t, 0, 0.4 * t); }
    else if (r < 0.4) mag.visible = false;
    else if (r < 0.66) { mag.visible = true; mag.position.set(ax - Mx, ay - My, az - Mz); mag.rotation.set(0, 0, 0); }
    else { mag.visible = true; mag.position.set(0, 0, 0); mag.rotation.set(0, 0, 0); }
  }

  animateGun(st, dt) {
    if (!this.vm) return;
    this.vmSwitch = Math.max(0, (this.vmSwitch || 0) - dt * 4);
    const u = this.vm.userData;
    const ads = st.ads || 0;
    const hip = 1 - ads;
    const bob = st.bob;
    const bobAmt = st.moveAmt * (hip + ads * 0.15);
    // hip: lower right. ads: the sight centred in front of your eye
    const hx = 0.13 - u.grip[0], hy = -0.2 - u.grip[1], hz = (u.pistol ? -0.42 : -0.5) - u.grip[2];
    const ax = -u.sight[0], ay = -u.sight[1], az = -u.eye - u.sight[2];
    const x = hx * hip + ax * ads + Math.cos(bob) * 0.012 * bobAmt + st.swayX * (hip + ads * 0.25);
    const y = hy * hip + ay * ads + Math.abs(Math.sin(bob)) * 0.012 * bobAmt - st.kick * (0.012 + 0.01 * hip) - this.vmSwitch * 0.25 + st.swayY * (hip + ads * 0.25) - st.land * 0.03;
    const z = hz * hip + az * ads + st.kick * (u.pistol ? 0.03 : 0.045);
    const sw = this.vmSwitch;
    let rx = st.kick * (0.06 + 0.06 * hip) + sw * 0.9, rz = sw * 0.6 + (st.slide || 0) * 0.32 * hip - (st.air || 0) * 0.04 * hip, ry = 0.04 * hip;
    let ox = 0, oy = 0, oz = 0;
    const spr = (st.sprint || 0) * hip; // sprinting: gun swung down and across the chest
    if (spr > 0) { rx -= spr * 0.45; ry += spr * 0.55; rz += spr * 0.15; ox -= spr * 0.04; oy -= spr * 0.06; oz += spr * 0.03; }
    if (st.reload > 0) {
      const r = Math.min(1, st.reload);
      const k = smooth(0, 0.16, r) * (1 - smooth(0.8, 1, r)); // tilt the gun over to look at the mag well
      rx += k * 0.16; rz -= k * (u.pistol ? 0.2 : 0.32); ry += k * 0.1; ox -= k * 0.035; oy += k * 0.025;
      const slap = r > 0.66 && r < 0.76 ? Math.sin((r - 0.66) / 0.1 * Math.PI) : 0; // the mag clicks home
      oy += slap * 0.018; rx += slap * 0.05;
      if (!u.pistol && r > 0.8 && r < 0.95) oz += Math.sin((r - 0.8) / 0.15 * Math.PI) * 0.03; // rack the charging handle
      this.reloadPose(u, r);
    } else this.reloadPose(u, 0);
    // the rail swaps to the full-screen scope once the sight is up
    if (st.scoped && u.scope && ads > 0.85) { this.vm.visible = false; return; }
    this.vm.visible = true;
    this.vm.position.set(x - (st.slide || 0) * 0.05 * hip + ox, y + (st.air || 0) * 0.02 * hip - (st.throwT || 0) * 0.3 + oy, z + oz);
    this.vm.rotation.set(rx, ry, rz);
    // a slightly narrower view-model lens while aiming, like a real eye focusing on the sight
    // (on a short phone screen the sight would fill a third of the height, so there the lens widens instead)
    const vf = this.compact ? 58 + ads * 4 : 58 - ads * 12;
    if (Math.abs(this.vmCamera.fov - vf) > 0.05) { this.vmCamera.fov = vf; this.vmCamera.updateProjectionMatrix(); }
    const fl = u.flash;
    if (fl) { fl.visible = st.flash > 0; fl.rotation.z = Math.random() * 3; fl.scale.setScalar(0.8 + Math.random() * 0.6); }
  }
}

// ==================================================================== builders

function makePickup(type) {
  const g = new THREE.Group();
  if (type === 'health') {
    // a medkit case
    const caseM = new THREE.MeshStandardMaterial({ color: '#d8d6cf', roughness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: '#1fa65a', roughness: 0.5, emissive: '#063d1c', emissiveIntensity: 0.4 }); // a green cross: red is for enemies only
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.2), caseM); g.add(body);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.21), red); const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, 0.21), red);
    g.add(a, b);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.015, 6, 14, Math.PI), new THREE.MeshStandardMaterial({ color: '#333', roughness: 0.6 }));
    handle.position.y = 0.16; g.add(handle);
  } else {
    // overdrive: a glowing energy cell
    const m = new THREE.MeshStandardMaterial({ color: '#ffcc55', emissive: '#ff9a00', emissiveIntensity: 1.2, roughness: 0.3 });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.34, 16), m); g.add(core);
    const capM = new THREE.MeshStandardMaterial({ color: '#2b2d30', metalness: 0.7, roughness: 0.4 });
    for (const y of [-0.2, 0.2]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 16), capM); cap.position.y = y; g.add(cap); }
  }
  const base = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 32), new THREE.MeshBasicMaterial({ color: type === 'health' ? '#8affb0' : '#ffd27a', transparent: true, opacity: 0.6, side: THREE.DoubleSide, toneMapped: false }));
  base.rotation.x = -Math.PI / 2; base.position.y = -0.86;
  g.add(base);
  g.traverse((o) => { if (o.isMesh && o !== base) o.castShadow = true; });
  return g;
}

const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
function crownAndTag(g, p, y = 2.45) {
  const crown = new THREE.Group();
  const cm = new THREE.MeshBasicMaterial({ color: '#ffd23d', depthTest: false, transparent: true });
  crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 8, 1, true), cm));
  for (let k = 0; k < 4; k++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.15, 4), cm); sp.position.set(Math.cos(k * Math.PI / 2) * 0.19, 0.11, Math.sin(k * Math.PI / 2) * 0.19); crown.add(sp); }
  crown.position.y = y; crown.traverse((o) => { o.renderOrder = 10; });
  g.add(crown);
  const boost = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.03, 6, 24), new THREE.MeshBasicMaterial({ color: '#ffb000', toneMapped: false }));
  boost.rotation.x = Math.PI / 2; boost.position.y = 0.15; g.add(boost);
  const tag = makeNameTag(p.name, p.color, botSub(p));
  tag.position.y = 2.2; g.add(tag);
  // spawn protection bubble
  const shieldM = new THREE.Mesh(new THREE.SphereGeometry(1.05, 24, 16), new THREE.MeshBasicMaterial({ color: '#9fe3ff', transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  shieldM.scale.set(0.75, 1.05, 0.75); shieldM.position.y = 0.95; shieldM.visible = false;
  g.add(shieldM);
  // bounty: a big gold star badge with the number, a fixed size on screen. From 3 up it shows through walls.
  const bounty = new THREE.Sprite(bountyMat(2));
  bounty.center.set(0.5, 0); bounty.scale.set(0.1, 0.05, 1); bounty.position.y = 2.5; bounty.visible = false; bounty.renderOrder = 11;
  g.add(bounty);
  // seen through walls: a plain body shape that is drawn only where something is in front of it (a wall),
  // blue for a teammate, red for an enemy your team has pinged. One simple mesh, no extra work for the
  // soldier model, so it costs next to nothing.
  const xray = new THREE.Mesh(XRAY_GEO, xrayMat('#4da3ff'));
  xray.position.y = 0.92; xray.visible = false; xray.renderOrder = 9; xray.frustumCulled = true;
  g.add(xray);
  // the same shape, drawn normally and very faint: what a teammate turns into when they stand right in
  // front of you (see MATE_FADE), so they never block your view or your thumbs
  const ghost = new THREE.Mesh(XRAY_GEO, ghostMat());
  ghost.position.y = 0.92; ghost.visible = false; ghost.renderOrder = 9;
  g.add(ghost);
  // scope glint: a small bright star at head height, a fixed size on screen, hidden by walls like the head
  const glint = new THREE.Sprite(glintMat());
  glint.position.y = 1.55; glint.visible = false; glint.renderOrder = 7;
  g.add(glint);
  return { crown, boost, tag, shieldM, bounty, xray, ghost, glint };
}
const XRAY_GEO = new THREE.CapsuleGeometry(0.34, 1.1, 3, 10);
const XRAY_MATS = {};
function xrayMat(color) {
  return XRAY_MATS[color] || (XRAY_MATS[color] = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthFunc: THREE.GreaterDepth, depthWrite: false, toneMapped: false, fog: false }));
}
// a teammate closer than this (metres from the camera) is drawn as the faint ghost shape
const MATE_FADE = 3.2;
let GHOST_MAT = null;
function ghostMat() {
  return GHOST_MAT || (GHOST_MAT = new THREE.MeshBasicMaterial({ color: '#4da3ff', transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false, fog: false }));
}
let GLINT_MAT = null;
function glintMat() {
  if (GLINT_MAT) return GLINT_MAT;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,0.9)'); gr.addColorStop(1, 'rgba(255,220,160,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  x.fillStyle = 'rgba(255,255,255,0.95)'; x.fillRect(2, 30, 60, 4); x.fillRect(30, 2, 4, 60); // a four-point star
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData = { shared: true };
  GLINT_MAT = new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, toneMapped: false });
  GLINT_MAT.userData.shared = true;
  return GLINT_MAT;
}
const BOUNTY_MATS = {};
function bountyMat(n) {
  if (BOUNTY_MATS[n]) return BOUNTY_MATS[n];
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  roundRect(x, 4, 6, 120, 52, 26);
  x.fillStyle = n >= 4 ? '#ff9f1a' : '#ffcc33'; x.fill(); x.lineWidth = 6; x.strokeStyle = 'rgba(40,24,0,0.9)'; x.stroke();
  // a drawn star (emoji fonts differ between devices)
  x.beginPath();
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 9 : 21; x.lineTo(38 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
  x.closePath(); x.fillStyle = '#fff6d0'; x.fill(); x.lineWidth = 3; x.strokeStyle = '#6b4300'; x.stroke();
  x.fillStyle = '#2a1700'; x.font = '900 40px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(n), 84, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData = { shared: true };
  const m = new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthWrite: false, depthTest: n < 3, transparent: true, toneMapped: false });
  m.userData.shared = true;
  return (BOUNTY_MATS[n] = m);
}
function makeSoldierAvatar(p) {
  const S = makeSoldier();
  if (!S) return null;
  const g = new THREE.Group();
  g.add(S.root);
  const armPivot = new THREE.Group(); armPivot.position.set(0, 1.43, 0); S.root.add(armPivot);
  const extra = crownAndTag(g, p);
  const mats = S.mats;
  return {
    g, soldier: S, armPivot, gunHolder: armPivot, mats, ...extra,
    setColor: (c) => { S.setColor(c); if (S.body) S.body.material.emissive.setRGB(0, 0, 0); },
    flash: 0, weapon: null,
  };
}

// fallback if the soldier model can't load: a simple blocky figure
function makeBlockAvatar(p) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: '#3a3d36', roughness: 0.8 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 0.35), bodyMat); torso.position.y = 1.15; g.add(torso);
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.3), dark); legs.position.y = 0.4; g.add(legs);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.34), dark); head.position.y = 1.7; g.add(head);
  const armPivot = new THREE.Group(); armPivot.position.set(0, 1.35, 0); g.add(armPivot);
  const extra = crownAndTag(g, p);
  return { g, armPivot, gunHolder: armPivot, mats: [bodyMat], setColor: (c) => bodyMat.color.set(c), flash: 0, weapon: null, ...extra };
}

function setAvatarGun(a, key) {
  a.weapon = key; a.casters = null; // the shadow-culling list is rebuilt with the new gun
  if (a.gun) { a.armPivot.remove(a.gun); disposeTree(a.gun, true); a.gun = null; }
  if (a.gunFlash) { a.gunFlash.parent && a.gunFlash.parent.remove(a.gunFlash); a.gunFlash.material.dispose(); a.gunFlash = null; }
  if (!key) return;
  const m = makeGun(key);
  if (!a.soldier) m.position.set(0.15, -0.1, -0.3);
  a.armPivot.add(m);
  a.gun = m;
  const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: A.sprites.burst || flashTex(), color: '#ffc27a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  fl.position.set(0, m.userData.sight[1] - (m.userData.rise || 0) - 0.07, m.userData.muzzleZ - 0.06);
  fl.scale.setScalar(0.4); fl.visible = false;
  m.add(fl);
  a.gunFlash = fl;
}

// name tag; bots get a second line with their skill and temperament (e.g. "Elite · Aggressive")
function makeNameTag(name, color, sub) {
  const c = document.createElement('canvas'); c.width = 256; c.height = sub ? 96 : 64;
  const g = c.getContext('2d');
  g.font = '700 32px system-ui, sans-serif';
  let w = g.measureText(name).width + 28;
  if (sub) { g.font = '800 22px system-ui, sans-serif'; w = Math.max(w, g.measureText(sub.text).width + 24); }
  w = Math.min(250, w);
  const h = sub ? 72 : 42;
  g.fillStyle = 'rgba(12,14,18,0.62)';
  roundRect(g, 128 - w / 2, 10, w, h, 8); g.fill();
  g.fillStyle = color; g.fillRect(128 - w / 2, 10, 5, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 32px system-ui, sans-serif'; g.fillStyle = '#fff';
  g.fillText(name, 131, 32);
  if (sub) { g.font = '800 22px system-ui, sans-serif'; g.fillStyle = sub.color; g.fillText(sub.text, 131, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.own = true;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true, toneMapped: false }));
  s.center.set(0.5, sub ? 0.33 : 0.5);
  s.scale.set(1.1, sub ? 0.4125 : 0.275, 1);
  return s;
}
const SKILL_NAME = { rookie: 'Rookie', chill: 'Easy', normal: 'Normal', sharp: 'Hard', elite: 'Elite' };
export function botSub(p) {
  const st = BOT_STYLES[p.style];
  if (!st || !(p.kind === 'bot' || p.kind === 'remoteBot')) return null;
  return { text: `${SKILL_NAME[p.skill] ? SKILL_NAME[p.skill] + ' · ' : ''}${st.label[0] + st.label.slice(1).toLowerCase()}`, color: st.color };
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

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

// free GPU memory. Shared materials (surfaces, guns) are kept unless they belong only to this object.
function disposeTree(o, keepShared = false) {
  o.traverse((c) => {
    if (c.isLight && c.dispose) c.dispose(); // frees a shadow-casting light's shadow map
    if (c.isSkinnedMesh && c.skeleton) c.skeleton.dispose(); // per-avatar bone texture
    if (c.geometry && !c.geometry.userData.shared && !c.isSprite) c.geometry.dispose(); // sprites share one geometry
    if (keepShared) return;
    if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => {
      if (m.userData.shared) return;
      if (m.map && m.map.userData.own) m.map.dispose();
      m.dispose();
    });
  });
}

// Copy of an HDR sky whose bright values are squashed (Reinhard-style) toward `cap`,
// so the sun disc stays a soft glow instead of a blown-out white blob.
function softSky(hdr, cap = 1.5) {
  const img = hdr.image, src = img.data, half = src instanceof Uint16Array;
  const out = new src.constructor(src.length);
  for (let i = 0; i < src.length; i++) {
    if ((i & 3) === 3) { out[i] = src[i]; continue; }
    const v = half ? THREE.DataUtils.fromHalfFloat(src[i]) : src[i];
    const w = v / (1 + v / cap);
    out[i] = half ? THREE.DataUtils.toHalfFloat(w) : w;
  }
  const t = new THREE.DataTexture(out, img.width, img.height, hdr.format, hdr.type);
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = hdr.colorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = hdr.flipY; t.needsUpdate = true;
  return t;
}

const _boomV = new THREE.Vector3();
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
