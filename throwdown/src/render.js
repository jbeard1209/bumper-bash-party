// Scene, arenas, camera and hit effects for Throwdown.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WALL } from './sim.js';

export const isTouch = matchMedia('(pointer: coarse)').matches;

export const ARENAS = {
  arena: { name: 'Main Event', sub: 'Sold-out arena', floor: '#20242e', mat: '#b9b4aa', accent: '#ff2e4d', accent2: '#2fb8ff', fog: '#07080d', sky: '#05060a', crowd: true, light: 1.0 },
  rooftop: { name: 'Rooftop', sub: 'City lights at midnight', floor: '#2a2d33', mat: '#a9a49a', accent: '#ffb000', accent2: '#ff4fd8', fog: '#120d24', sky: '#120d24', city: true, light: 0.9 },
  gym: { name: 'Back Gym', sub: 'Where it all started', floor: '#3a2a20', mat: '#c9302c', accent: '#ffd166', accent2: '#ffffff', fog: '#1c140f', sky: '#1c140f', gym: true, light: 1.1 },
};

function canvasTex(w, h, draw, { repeat = null, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

export class Renderer {
  constructor(el) {
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // phones and tablets: a lighter start (the frame-time governor still adjusts from here)
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    r.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.5 : 2));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = coarse ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    el.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
    this.cam.position.set(0, 1.4, 5.5);
    const pm = new THREE.PMREMGenerator(r);
    this.env = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    this.scene.environment = this.env; this.scene.environmentIntensity = 0.3;
    // fixed light rig (never added/removed during play: avoids shader recompiles)
    this.hemi = new THREE.HemisphereLight(0xb8c6ff, 0x2a1a10, 0.35); this.scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xfff1e0, 2.6);
    sun.position.set(2.5, 7, 4); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); const sc = sun.shadow.camera; sc.left = -5; sc.right = 5; sc.top = 4; sc.bottom = -1; sc.near = 1; sc.far = 20;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.045;
    this.scene.add(sun, sun.target);
    this.rimA = new THREE.DirectionalLight(0xff3355, 1.4); this.rimA.position.set(-5, 3, -4); this.scene.add(this.rimA);
    this.rimB = new THREE.DirectionalLight(0x33bbff, 1.4); this.rimB.position.set(5, 3, -4); this.scene.add(this.rimB);
    this.arenaGroup = new THREE.Group(); this.scene.add(this.arenaGroup);
    // post
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fx = new FX(this.scene);
    this.shake = 0; this.jolt = 0; this.joltV = 0; this.camT = 0; this.zoom = 0; this.focus = new THREE.Vector3(0, 1.1, 0); this.camMode = 'fight';
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setSize(w, h); this.composer.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.bloom.resolution.set(w / 2, h / 2);
  }

  buildArena(id) {
    const A = ARENAS[id] || ARENAS.arena; this.arenaId = id;
    const g = this.arenaGroup;
    g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { for (const m of [].concat(o.material)) { if (m.map) m.map.dispose(); m.dispose(); } } });
    g.clear(); this.crowdMesh = null; this.hype = 0;
    this.scene.background = new THREE.Color(A.sky);
    this.scene.fog = new THREE.Fog(A.fog, 14, 46);
    this.rimA.color.set(A.accent); this.rimB.color.set(A.accent2);
    this.sun.intensity = 2.0 * A.light;
    // the fighting floor: a raised square ring with a printed mat
    const S = WALL + 1.2;
    const matTex = canvasTex(1024, 1024, (c, w, h) => {
      c.fillStyle = A.mat; c.fillRect(0, 0, w, h);
      const grd = c.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, w * 0.7); grd.addColorStop(0, 'rgba(255,255,255,0.06)'); grd.addColorStop(1, 'rgba(0,0,0,0.22)');
      c.fillStyle = grd; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 2500; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      c.strokeStyle = A.accent; c.globalAlpha = 0.9; c.lineWidth = 10; c.beginPath(); c.arc(w / 2, h / 2, w * 0.17, 0, Math.PI * 2); c.stroke();
      c.globalAlpha = 0.85; c.fillStyle = A.accent; c.font = '900 italic 120px "Arial Black", Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.save(); c.translate(w / 2, h / 2); c.scale(1, 0.85); c.fillText('THROW', 0, -50); c.fillStyle = A.accent2; c.fillText('DOWN', 0, 60); c.restore();
      c.globalAlpha = 0.5; c.strokeStyle = '#000'; c.lineWidth = 6; c.strokeRect(14, 14, w - 28, h - 28);
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(S * 2, 0.6, S * 1.6), [
      new THREE.MeshStandardMaterial({ color: A.floor, roughness: 0.7 }), new THREE.MeshStandardMaterial({ color: A.floor, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.82 }), new THREE.MeshStandardMaterial({ color: A.floor }),
      new THREE.MeshStandardMaterial({ color: A.floor, roughness: 0.6, emissive: new THREE.Color(A.accent), emissiveIntensity: 0.06 }), new THREE.MeshStandardMaterial({ color: A.floor }),
    ]);
    floor.position.y = -0.3; floor.receiveShadow = true; g.add(floor);
    // apron skirt with light strip
    const strip = new THREE.Mesh(new THREE.BoxGeometry(S * 2 + 0.02, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: new THREE.Color(A.accent).multiplyScalar(2.2) }));
    strip.position.set(0, -0.08, S * 0.8 + 0.01); g.add(strip);
    // posts + ropes (back side and sides; the front stays open so the camera sees in)
    const postMat = new THREE.MeshStandardMaterial({ color: '#16181d', roughness: 0.3, metalness: 0.6 });
    const padMat = new THREE.MeshStandardMaterial({ color: A.accent, roughness: 0.5, emissive: new THREE.Color(A.accent), emissiveIntensity: 0.25 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.45, emissive: new THREE.Color(A.accent2), emissiveIntensity: 0.35 });
    const corners = [[-S + 0.15, -S * 0.8 + 0.15], [S - 0.15, -S * 0.8 + 0.15], [-S + 0.15, S * 0.8 - 0.15], [S - 0.15, S * 0.8 - 0.15]];
    for (const [x, z] of corners) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.5, 12), postMat); p.position.set(x, 0.75, z); p.castShadow = true; g.add(p);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.05, 0.2), padMat); pad.position.set(x, 0.75, z); g.add(pad);
    }
    const rope = (a, b, y) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 8), ropeMat);
      m.position.set((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2); m.rotation.z = Math.PI / 2; m.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      g.add(m);
    };
    for (const y of [0.45, 0.85, 1.25]) { rope(corners[0], corners[1], y); rope(corners[0], corners[2], y); rope(corners[1], corners[3], y); }
    // surroundings
    if (A.crowd) this.buildCrowd(g, A);
    if (A.city) this.buildCity(g, A);
    if (A.gym) this.buildGym(g, A);
    // overhead light truss
    const truss = new THREE.Mesh(new THREE.BoxGeometry(S * 2.4, 0.18, 0.18), postMat); truss.position.set(0, 6.4, -1.5); g.add(truss);
    const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3dc').multiplyScalar(3) });
    const coneMat = new THREE.MeshBasicMaterial({ color: '#fff1d6', transparent: true, opacity: 0.025, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide });
    for (let i = -2; i <= 2; i++) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 16), lampMat); lamp.position.set(i * 1.7, 6.3, -1.5); g.add(lamp);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6.2, 24, 1, true), coneMat); cone.position.set(i * 1.7, 3.2, -1.5); g.add(cone);
    }
    this.fx.reset();
  }
  buildCrowd(g, A) {
    const N = 900, geo = new THREE.CapsuleGeometry(0.2, 0.55, 3, 6);
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0 });
    const im = new THREE.InstancedMesh(geo, mat, N); const m = new THREE.Matrix4(), c = new THREE.Color();
    let k = 0;
    for (let row = 0; row < 9 && k < N; row++) {
      const z = -7 - row * 1.1, y = 0.2 + row * 0.55;
      for (let x = -14; x <= 14 && k < N; x += 0.55 + Math.random() * 0.15) {
        m.makeTranslation(x + Math.random() * 0.2, y + Math.random() * 0.12, z + Math.random() * 0.3); im.setMatrixAt(k, m);
        c.setHSL(Math.random(), 0.4, 0.015 + Math.random() * 0.04); im.setColorAt(k, c); k++;
      }
    }
    for (const side of [-1, 1]) for (let row = 0; row < 7 && k < N; row++) {
      const x = side * (8 + row * 1.1), y = 0.2 + row * 0.55;
      for (let z = -6; z <= 5 && k < N; z += 0.6) { m.makeTranslation(x, y + Math.random() * 0.12, z); im.setMatrixAt(k, m); c.setHSL(Math.random(), 0.4, 0.015 + Math.random() * 0.035); im.setColorAt(k, c); k++; }
    }
    im.count = k; g.add(im); this.crowdMesh = im;
    // seating blocks under the crowd
    const stand = new THREE.Mesh(new THREE.BoxGeometry(32, 6, 11), new THREE.MeshStandardMaterial({ color: '#0c0d12', roughness: 1 }));
    stand.position.set(0, -0.2, -12.5); stand.rotation.x = 0.46; g.add(stand);
    // camera flashes: small bright sprites that blink
    const fl = new THREE.BufferGeometry(), P = new Float32Array(60 * 3);
    for (let i = 0; i < 60; i++) { P[i * 3] = (Math.random() - 0.5) * 26; P[i * 3 + 1] = 0.6 + Math.random() * 4.5; P[i * 3 + 2] = -7.5 - Math.random() * 9; }
    fl.setAttribute('position', new THREE.BufferAttribute(P, 3));
    this.flashes = new THREE.Points(fl, new THREE.PointsMaterial({ color: '#ffffff', size: 0.22, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.add(this.flashes);
    // big screens
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.6), new THREE.MeshBasicMaterial({ map: canvasTex(512, 220, (c, w, h) => { const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, A.accent); gr.addColorStop(1, A.accent2); c.fillStyle = gr; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(8, 8, w - 16, h - 16); c.fillStyle = '#fff'; c.font = '900 italic 70px Impact, sans-serif'; c.textAlign = 'center'; c.fillText('THROWDOWN', w / 2, h / 2 + 24); }), toneMapped: false }));
    scr.position.set(0, 8.6, -13); g.add(scr);
  }
  buildCity(g, A) {
    const win = canvasTex(64, 128, (c, w, h) => { c.fillStyle = '#0b0a14'; c.fillRect(0, 0, w, h); for (let y = 4; y < h; y += 9) for (let x = 4; x < w; x += 8) { if (Math.random() < 0.45) { c.fillStyle = Math.random() < 0.7 ? '#ffd58a' : '#8fd7ff'; c.globalAlpha = 0.4 + Math.random() * 0.6; c.fillRect(x, y, 4, 5); } } }, { repeat: [1, 1] });
    const mat = new THREE.MeshStandardMaterial({ color: '#141221', emissive: '#ffffff', emissiveMap: win, emissiveIntensity: 0.9, roughness: 0.9 });
    for (let i = 0; i < 46; i++) {
      const w = 2 + Math.random() * 4, h = 6 + Math.random() * 26, d = 2 + Math.random() * 4;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      const ang = -Math.PI * 0.95 + (i / 46) * Math.PI * 0.9 + (Math.random() - 0.5) * 0.05, rad = 22 + Math.random() * 18;
      b.position.set(Math.cos(ang) * rad, h / 2 - 8, Math.sin(ang) * rad); g.add(b);
    }
    // rooftop deck around the ring
    const deck = new THREE.Mesh(new THREE.BoxGeometry(30, 0.2, 18), new THREE.MeshStandardMaterial({ color: '#26242c', roughness: 0.95 }));
    deck.position.set(0, -0.7, -3); deck.receiveShadow = true; g.add(deck);
    const rail = new THREE.MeshStandardMaterial({ color: A.accent, emissive: A.accent, emissiveIntensity: 1.2 });
    const r = new THREE.Mesh(new THREE.BoxGeometry(30, 0.06, 0.06), rail); r.position.set(0, 0.4, -11.8); g.add(r);
    // moon
    const moon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshBasicMaterial({ color: '#ffe9c4' })); moon.position.set(-14, 16, -40); g.add(moon);
  }
  buildGym(g, A) {
    const brick = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#5a2e22'; c.fillRect(0, 0, w, h); c.fillStyle = '#3a1d15'; for (let y = 0; y < h; y += 32) { c.fillRect(0, y, w, 3); for (let x = (y / 32) % 2 ? 0 : 32; x < w; x += 64) c.fillRect(x, y, 3, 32); } for (let i = 0; i < 1500; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.15})`; c.fillRect(Math.random() * w, Math.random() * h, 3, 3); } }, { repeat: [8, 3] });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 12), new THREE.MeshStandardMaterial({ map: brick, roughness: 0.95 })); wall.position.set(0, 5, -9); g.add(wall);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(40, 24), new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.8 })); fl.rotation.x = -Math.PI / 2; fl.position.set(0, -0.6, -2); fl.receiveShadow = true; g.add(fl);
    // heavy bags
    const bagMat = new THREE.MeshStandardMaterial({ color: '#7a1414', roughness: 0.55 });
    for (const x of [-7, -4.6, 4.6, 7]) { const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.0, 6, 16), bagMat); b.position.set(x, 1.6, -6.5); b.castShadow = true; g.add(b); const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 2.2), new THREE.MeshStandardMaterial({ color: '#777' })); ch.position.set(x, 3.3, -6.5); g.add(ch); }
    // a poster
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.2), new THREE.MeshBasicMaterial({ map: canvasTex(240, 320, (c, w, h) => { c.fillStyle = '#f3e3c3'; c.fillRect(0, 0, w, h); c.fillStyle = '#c9302c'; c.font = '900 italic 44px Impact, sans-serif'; c.textAlign = 'center'; c.fillText('FRIDAY', w / 2, 70); c.fillText('NIGHT', w / 2, 118); c.fillStyle = '#222'; c.font = '700 22px sans-serif'; c.fillText('THROWDOWN', w / 2, 290); c.fillRect(30, 140, w - 60, 110); }) }));
    poster.position.set(-3, 3.8, -8.95); g.add(poster);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd89a').multiplyScalar(3) })); lamp.position.set(0, 7.5, -1); g.add(lamp);
  }

  // camera: side-on, framing both fighters
  punch(dir, power) { this.joltV += dir * power * 18; }
  updateCamera(fs, dt, mode = 'fight') {
    this.camT += dt;
    const [a, b] = fs;
    // a fighter lying on the mat reaches back past their feet position: keep their head in frame too
    let lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
    if (mode === 'fight') for (const f of fs) if (f.st === 'bottom' || f.st === 'knockdown') { const hx = f.x - (f.face || 1) * 1.3; lo = Math.min(lo, hx); hi = Math.max(hi, hx); }
    const mid = (lo + hi) / 2, gap = hi - lo;
    let dist = Math.max(3.6, Math.min(6.4, 2.9 + gap * 1.05)) / Math.min(1, this.cam.aspect / 1.55) - this.zoom * 0.8;
    // swing the camera toward the middle of the ring as the action nears a side, so a corner post never fills the shot
    let tx = mid, ty = 1.02, yaw = 0.16 - Math.max(-3.4, Math.min(3.4, mid)) * 0.11 + Math.sin(this.camT * 0.15) * 0.04, h = 1.36;
    // on the mat: closer and higher, looking down on the bodies, with them a little above the middle of the
    // screen so the position name above and the submission meter below never cover them
    const onMat = mode === 'fight' && fs.some((f) => f.st === 'top') && fs.some((f) => f.st === 'bottom');
    this.mat = (this.mat || 0) + ((onMat ? 1 : 0) - (this.mat || 0)) * Math.min(1, dt * 3);
    if (this.mat > 0.001) {
      const k = this.mat, portrait = this.cam.aspect < 1;
      ty += (portrait ? -0.15 : -0.72) * k; h += (portrait ? 0.9 : 0.45) * k; dist *= 1 - (portrait ? 0.05 : 0.16) * k;
    }
    if (mode === 'intro') { yaw = 0.55 - Math.min(1, this.camT / 2.5) * 0.4; dist += 1.0 - Math.min(1, this.camT / 2.5); }
    if (mode === 'ko') { yaw = 0.16 + this.camT * 0.12; dist *= 0.85; h = 1.1; }
    if (mode === 'menu') { yaw = 0.6 + Math.sin(this.camT * 0.1) * 0.25; dist = 4.4; ty = 1.05; h = 1.3; }
    this.focus.x += (tx - this.focus.x) * Math.min(1, dt * 6); this.focus.y += (ty - this.focus.y) * Math.min(1, dt * 4);
    const cx = this.focus.x + Math.sin(yaw) * dist, cz = Math.cos(yaw) * dist;
    this.cam.position.x += (cx - this.cam.position.x) * Math.min(1, dt * 5);
    this.cam.position.z += (cz - this.cam.position.z) * Math.min(1, dt * 5);
    this.cam.position.y += (h - this.cam.position.y) * Math.min(1, dt * 4);
    this.cam.lookAt(this.focus);
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.06;
      this.cam.position.x += (Math.random() - 0.5) * s; this.cam.position.y += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - dt * 3);
    }
    // directional jolt: the camera is knocked the way the strike travels, then springs back with a little roll
    if (this.jolt || this.joltV) {
      const sd = Math.min(dt, 1 / 30); this.joltV += (-this.jolt * 900 - this.joltV * 38) * sd; this.jolt += this.joltV * sd;
      if (Math.abs(this.jolt) < 1e-4 && Math.abs(this.joltV) < 1e-3) { this.jolt = 0; this.joltV = 0; }
      this.cam.position.x += this.jolt; this.cam.rotateZ(-this.jolt * 0.35);
    }
    this.zoom = Math.max(0, this.zoom - dt * 1.5);
    this.sun.target.position.set(this.focus.x, 0, 0); this.sun.position.set(this.focus.x + 2.5, 7, 4);
    // the crowd jumps on big moments, and more cameras flash
    this.hype = Math.max(0, (this.hype || 0) - dt * 0.35);
    if (this.crowdMesh) this.crowdMesh.position.y = Math.abs(Math.sin(this.camT * 8)) * 0.07 * this.hype;
    if (this.flashes && this.hype > 0.3 && Math.random() < this.hype * 0.25) this.flashes.material.opacity = 1;
    if (this.flashes) this.flashes.material.opacity = Math.random() < 0.15 ? 0.9 : this.flashes.material.opacity * 0.8;
  }
  render(dt) { this.fx.update(dt, this.cam); this.composer.render(dt); }

  // compile every shader on the loading screen, so the first punch doesn't stutter
  warmUp() {
    this.fx.burst(new THREE.Vector3(0, -50, 0), 'hit', 1); this.fx.burst(new THREE.Vector3(0, -50, 0), 'block', 1);
    // pooled objects that start hidden (impact rings etc.) must be visible while compiling, or their programs are skipped
    const hidden = []; this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    // the scene renders into the composer's target, whose programs differ from the canvas ones: compile against both
    const prev = this.r.getRenderTarget();
    if (this.composer.renderTarget1) { this.r.setRenderTarget(this.composer.renderTarget1); this.r.compile(this.scene, this.cam); }
    this.r.setRenderTarget(null); this.r.compile(this.scene, this.cam);
    this.r.setRenderTarget(prev);
    this.composer.render(0.016);
    for (const o of hidden) o.visible = false;
    this.fx.update(10, this.cam);
  }
}

// ---------------------------------------------------------------- pooled hit effects (no allocations during play)
class FX {
  constructor(scene) {
    this.scene = scene;
    const N = 160;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 3); this.vel = new Float32Array(N * 3); this.life = new Float32Array(N); this.n = N; this.k = 0;
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const sprite = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    this.pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.09, map: sprite, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.pts.frustumCulled = false; scene.add(this.pts);
    // impact rings
    this.rings = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.75, 32), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
      m.visible = false; scene.add(m); this.rings.push({ m, t: 1 });
    }
    this.ri = 0;
    this.reset();
  }
  reset() { this.life.fill(0); for (let i = 0; i < this.n; i++) this.pos[i * 3 + 1] = -100; }
  burst(p, kind, power = 1) {
    const color = kind === 'block' ? [0.5, 0.8, 1.6] : kind === 'counter' ? [2.4, 1.6, 0.3] : kind === 'surge' ? [2.2, 0.5, 1.6] : kind === 'dodge' ? [0.7, 0.7, 0.7] : [2.2, 1.2, 0.6];
    const count = kind === 'dodge' ? 6 : Math.round(14 + 14 * power);
    for (let j = 0; j < count; j++) {
      const i = this.k = (this.k + 1) % this.n;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2, s = (1.5 + Math.random() * 3.5) * (0.6 + power * 0.5);
      this.vel[i * 3] = Math.cos(a) * Math.cos(b) * s; this.vel[i * 3 + 1] = Math.sin(b) * s + 1; this.vel[i * 3 + 2] = Math.sin(a) * Math.cos(b) * s;
      this.col[i * 3] = color[0]; this.col[i * 3 + 1] = color[1]; this.col[i * 3 + 2] = color[2];
      this.life[i] = 0.25 + Math.random() * 0.3;
    }
    if (kind !== 'dodge') {
      const r = this.rings[this.ri = (this.ri + 1) % this.rings.length];
      r.m.position.copy(p); r.t = 0; r.m.visible = true; r.power = power; r.m.material.color.setRGB(...color.map((v) => v * 0.6));
    }
  }
  // sweat flicked off on a head shot: small pale droplets thrown away from the puncher
  spray(p, dir, power = 1) {
    const count = Math.round(10 * power);
    for (let j = 0; j < count; j++) {
      const i = this.k = (this.k + 1) % this.n;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y + 0.05; this.pos[i * 3 + 2] = p.z;
      const s = (1.8 + Math.random() * 2.6) * power;
      this.vel[i * 3] = dir * s * (0.6 + Math.random() * 0.5); this.vel[i * 3 + 1] = (Math.random() * 1.6 - 0.1) * s * 0.5 + 0.6; this.vel[i * 3 + 2] = (Math.random() - 0.5) * s * 0.9;
      this.col[i * 3] = 0.85; this.col[i * 3 + 1] = 0.92; this.col[i * 3 + 2] = 1.05;
      this.life[i] = 0.3 + Math.random() * 0.35;
    }
  }
  update(dt, cam) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -100; continue; }
      this.vel[i * 3 + 1] -= 9 * dt;
      for (let k = 0; k < 3; k++) { this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt; this.vel[i * 3 + k] *= 0.94; }
      const f = Math.min(1, this.life[i] * 4); this.col[i * 3] *= 0.97 + 0.03 * f; this.col[i * 3 + 1] *= 0.95; this.col[i * 3 + 2] *= 0.95;
    }
    this.pts.geometry.attributes.position.needsUpdate = true; this.pts.geometry.attributes.color.needsUpdate = true;
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      r.t += dt * 4; const s = 0.1 + r.t * 0.35 * (r.power || 1);
      r.m.scale.setScalar(s); r.m.material.opacity = Math.max(0, 0.9 - r.t); r.m.quaternion.copy(cam.quaternion);
      if (r.t >= 1) r.m.visible = false;
    }
  }
}
