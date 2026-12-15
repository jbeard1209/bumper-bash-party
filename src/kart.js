// A glossy little kart that runs in lanes: hold go/back for speed, dash between lanes, hop,
// and spend energy on the Action button (Dash burst or Zap).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { sfx } from './audio.js';

export const LANES = 5;
export const LANE_W = 3.6;
// lane 0 is on the left of the screen (the camera looks down +z, so screen-left is +x)
export const laneX = (l) => ((LANES - 1) / 2 - l) * LANE_W;

const GRAVITY = 30;
export const BASE_MAX = 30;
const ACCEL = 16;
const DASH_SPEED = 24;
const JUMP_V = 10.5;
export const DASH_COST = 30;
export const ZAP_COST = 50;
export const ENERGY_REGEN = 5;

export const PLAYER_COLORS = [0xff3d6e, 0x3d9bff, 0xffc61a, 0x3ddc84, 0xb36bff, 0xff8a1f, 0x1fd1e0, 0xff7ac3, 0xa9e34b, 0xf1f3f5];
export const PLAYER_CSS = ['#ff3d6e', '#3d9bff', '#ffc61a', '#3ddc84', '#b36bff', '#ff8a1f', '#1fd1e0', '#ff7ac3', '#a9e34b', '#f1f3f5'];

// shared kart parts
const KG = {};
function kartGeos() {
  if (KG.ready) return KG;
  KG.ready = true;
  KG.chassis = new RoundedBoxGeometry(2.3, 0.55, 3.6, 4, 0.26);
  KG.pod = new RoundedBoxGeometry(0.7, 0.6, 2.0, 3, 0.25);
  KG.nose = new RoundedBoxGeometry(1.5, 0.42, 1.2, 3, 0.2);
  KG.cockpit = new RoundedBoxGeometry(1.5, 0.5, 1.5, 3, 0.22);
  KG.bumper = new RoundedBoxGeometry(2.5, 0.3, 0.36, 3, 0.14);
  KG.wing = new RoundedBoxGeometry(2.4, 0.12, 0.7, 2, 0.05);
  KG.strut = new THREE.BoxGeometry(0.12, 0.5, 0.25);
  KG.tire = new THREE.CylinderGeometry(0.52, 0.52, 0.55, 24);
  KG.tread = new THREE.TorusGeometry(0.5, 0.06, 6, 24);
  KG.hub = new THREE.CylinderGeometry(0.26, 0.26, 0.58, 12);
  KG.light = new THREE.CircleGeometry(0.16, 16);
  KG.tail = new THREE.PlaneGeometry(0.5, 0.14);
  KG.pipe = new THREE.CylinderGeometry(0.13, 0.17, 0.5, 12);
  KG.flame = new THREE.ConeGeometry(0.2, 1.0, 10).rotateX(-Math.PI / 2);
  KG.torso = new THREE.SphereGeometry(0.45, 18, 14);
  KG.head = new THREE.SphereGeometry(0.56, 28, 20);
  KG.helmet = new THREE.SphereGeometry(0.62, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.56);
  KG.visor = new THREE.SphereGeometry(0.5, 20, 12, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.36, Math.PI * 0.22);
  KG.eye = new THREE.SphereGeometry(0.13, 14, 10);
  KG.pupil = new THREE.SphereGeometry(0.075, 10, 8);
  KG.arm = new THREE.CapsuleGeometry(0.12, 0.45, 4, 8);
  KG.glow = new THREE.PlaneGeometry(2.6, 4.2);
  KG.tireMat = new THREE.MeshStandardMaterial({ color: 0x1c1d22, roughness: 0.75 });
  KG.chromeMat = new THREE.MeshStandardMaterial({ color: 0xdee2e6, roughness: 0.15, metalness: 1 });
  KG.darkMat = new THREE.MeshStandardMaterial({ color: 0x25262e, roughness: 0.5, metalness: 0.2 });
  KG.whiteMat = new THREE.MeshPhysicalMaterial({ color: 0xf8f9fa, roughness: 0.3, clearcoat: 0.6 });
  KG.skinMat = new THREE.MeshStandardMaterial({ color: 0xffd6b0, roughness: 0.55 });
  KG.headMat = new THREE.MeshBasicMaterial({ color: 0xfff3bf });
  KG.headLight = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3bf, emissiveIntensity: 1.6 });
  KG.tailLight = new THREE.MeshStandardMaterial({ color: 0xff2040, emissive: 0xff1030, emissiveIntensity: 2.2 });
  KG.visorMat = new THREE.MeshPhysicalMaterial({ color: 0x1b2a4a, roughness: 0.05, metalness: 0.4, clearcoat: 1 });
  KG.eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
  KG.pupilMat = new THREE.MeshStandardMaterial({ color: 0x14142b, roughness: 0.1 });
  KG.flameMat = new THREE.MeshBasicMaterial({ color: 0x74e0ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  KG.glowTex = new THREE.CanvasTexture(c);
  return KG;
}

const paint = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.08 });

export class Kart {
  constructor(scene, idx, name, isBot = false) {
    this.idx = idx;
    this.name = name;
    this.isBot = isBot;
    this.color = PLAYER_COLORS[idx % PLAYER_COLORS.length];
    this.css = PLAYER_CSS[idx % PLAYER_CSS.length];
    this.matchScore = 0;
    this.handicapMul = 1;
    this.buildMesh(scene);
    this.resetState();
  }

  resetState() {
    this.z = 0; this.prevZ = 0; this.x = 0; this.lane = 2; this.prevLane = 2; this.y = 0; this.vy = 0; this.speed = 0;
    this.grounded = true;
    this.boost = 0; this.stun = 0; this.shield = 0; this.mega = 0; this.ghost = 0; this.magnet = 0; this.comet = 0;
    this.dashT = 0; this.energy = 40; this.zapFx = 0; this.immune = 0;
    this.out = false; this.falling = false; this.finished = false;
    this.speedMul = 1; this.carryMul = 1;
    this.scale = 1; this.spin = 0; this.tilt = 0;
    this.lastHitBy = null; this.lastHitTime = -99;
    this.botMemo = {};
    this.group.visible = true;
  }

  buildMesh(scene) {
    const G = kartGeos();
    const g = new THREE.Group();
    const body = new THREE.Group();
    g.add(body);
    const c = this.color;
    const pm = paint(c);
    this.paint = pm;
    const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    add(G.chassis, pm, 0, 0.62, 0);
    for (const sx of [-1, 1]) add(G.pod, pm, sx * 1.22, 0.62, -0.2);
    add(G.nose, pm, 0, 0.72, 1.85);
    add(G.cockpit, G.darkMat, 0, 0.98, -0.45);
    add(G.bumper, G.whiteMat, 0, 0.45, 2.3);
    add(G.bumper, G.darkMat, 0, 0.5, -1.85);
    const wing = add(G.wing, pm, 0, 1.6, -1.6);
    for (const sx of [-0.7, 0.7]) add(G.strut, G.darkMat, sx, 1.3, -1.55);
    wing.rotation.x = 0.08;
    // headlights + tail lights (they glow through the bloom)
    for (const sx of [-0.45, 0.45]) {
      const h = new THREE.Mesh(G.light, G.headLight); h.position.set(sx, 0.78, 2.46); body.add(h);
      const t = new THREE.Mesh(G.tail, G.tailLight); t.position.set(sx * 1.6, 0.66, -1.83); t.rotation.y = Math.PI; body.add(t);
    }
    this.flames = [];
    for (const sx of [-0.55, 0.55]) {
      const p = add(G.pipe, G.chromeMat, sx, 0.72, -2.05); p.rotation.x = Math.PI / 2;
      const f = new THREE.Mesh(G.flame, G.flameMat.clone()); f.position.set(sx, 0.72, -2.75); f.visible = false; body.add(f);
      this.flames.push(f);
    }
    // driver: round buddy with a glossy helmet in team color
    const driver = new THREE.Group(); driver.position.set(0, 1.25, -0.45); body.add(driver);
    add(G.torso, pm, 0, 0, 0, driver).scale.set(1, 1.05, 0.9);
    add(G.head, G.skinMat, 0, 0.78, 0, driver);
    const helmet = add(G.helmet, pm, 0, 0.82, -0.02, driver); helmet.rotation.x = -0.3;
    const visor = add(G.visor, G.visorMat, 0, 0.82, 0.04, driver); visor.rotation.x = -0.02;
    for (const sx of [-0.19, 0.19]) {
      const eye = new THREE.Mesh(G.eye, G.eyeMat); eye.scale.set(0.8, 1.15, 0.5); eye.position.set(sx, 0.62, 0.47); driver.add(eye);
      const pupil = new THREE.Mesh(G.pupil, G.pupilMat); pupil.position.set(sx, 0.62, 0.53); driver.add(pupil);
    }
    for (const sx of [-0.4, 0.4]) { const a = add(G.arm, pm, sx, 0.05, 0.35, driver); a.rotation.x = -1.1; }
    this.driver = driver;
    this.wheels = [];
    for (const [x, z, r] of [[-1.25, 1.35, 0.9], [1.25, 1.35, 0.9], [-1.3, -1.15, 1.08], [1.3, -1.15, 1.08]]) {
      const w = new THREE.Group();
      const tire = new THREE.Mesh(G.tire, G.tireMat); tire.rotation.z = Math.PI / 2; tire.castShadow = true; w.add(tire);
      const hub = new THREE.Mesh(G.hub, G.chromeMat); hub.rotation.z = Math.PI / 2; w.add(hub);
      for (const s of [-1, 1]) { const tr = new THREE.Mesh(G.tread, G.darkMat); tr.rotation.y = Math.PI / 2; tr.position.x = s * 0.2; w.add(tr); }
      w.position.set(x, 0.52 * r, z); w.scale.setScalar(r);
      body.add(w); this.wheels.push(w);
    }
    // under-glow in team color
    const glow = new THREE.Mesh(G.glow, new THREE.MeshBasicMaterial({ color: c, map: G.glowTex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.06; g.add(glow);
    this.underglow = glow;
    // crown for the match leader
    const crown = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd43b, metalness: 1, roughness: 0.18, emissive: 0x5c3b00, side: THREE.DoubleSide });
    crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 16, 1, true), gold));
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 8), gold);
      const a = (i / 5) * Math.PI * 2;
      sp.position.set(Math.cos(a) * 0.38, 0.28, Math.sin(a) * 0.38); crown.add(sp);
    }
    crown.position.set(0, 1.55, 0); crown.visible = false;
    driver.add(crown);
    this.crown = crown;
    const shield = new THREE.Mesh(new THREE.SphereGeometry(2.3, 32, 20), new THREE.MeshPhysicalMaterial({ color: 0x74c0fc, emissive: 0x1c7ed6, emissiveIntensity: 0.6, transparent: true, opacity: 0.25, roughness: 0.05, depthWrite: false }));
    shield.position.y = 1.2; shield.visible = false; g.add(shield);
    this.shieldMesh = shield;
    const aura = new THREE.Mesh(new THREE.SphereGeometry(2.3, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
    aura.position.y = 1.1; aura.visible = false; g.add(aura);
    this.aura = aura;
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.5, 4), new THREE.MeshBasicMaterial({ color: c }));
    marker.rotation.x = Math.PI; marker.position.y = 4.2;
    g.add(marker);
    this.marker = marker;
    const blob = new THREE.Mesh(new THREE.CircleGeometry(1.5, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    scene.add(blob);
    this.blob = blob;
    this.body = body;
    this.group = g;
    scene.add(g);
  }

  place(lane, z) {
    this.resetState();
    this.lane = this.prevLane = lane; this.x = laneX(lane); this.z = this.prevZ = z;
    this.syncMesh(0, 0);
  }

  get maxSpeed() {
    let m = BASE_MAX * this.speedMul * this.handicapMul * this.carryMul;
    if (this.boost > 0) m *= 1.4;
    if (this.dashT > 0) m *= this.carryMul < 1 ? 1.12 : 1.55; // the star is heavy: holders' dashes are short
    if (this.comet > 0) m *= 1.75;
    return m;
  }

  get laneDashing() { return Math.abs(laneX(this.lane) - this.x) > 0.3; }
  // phases through obstacles
  get phasing() { return this.dashT > 0 || this.comet > 0; }

  update(dt, ctl, mode) {
    this.prevZ = this.z;
    for (const t of ['boost', 'shield', 'mega', 'ghost', 'magnet', 'comet', 'dashT', 'zapFx', 'immune']) this[t] = Math.max(0, this[t] - dt);
    this.energy = Math.min(100, this.energy + ENERGY_REGEN * (mode.regenMul || 1) * dt);
    this.scale += ((this.mega > 0 ? 1.55 : 1) - this.scale) * Math.min(1, dt * 6);
    const stunned = this.stun > 0;
    if (stunned) this.stun -= dt;
    if (!stunned && !this.falling) {
      if (ctl.left && this.lane > 0) { this.prevLane = this.lane; this.lane--; this.tilt = -1; sfx.dash(); }
      if (ctl.right && this.lane < LANES - 1) { this.prevLane = this.lane; this.lane++; this.tilt = 1; sfx.dash(); }
      if (ctl.jump && this.grounded) { this.vy = JUMP_V; this.grounded = false; sfx.hop(); }
      if (ctl.action) mode.action(this);
    }
    let target = 0;
    if (!stunned && !this.falling) {
      if (ctl.go) target = this.maxSpeed;
      else if (ctl.back) target = this.speed > 1 ? 0 : -6;
      else target = Math.max(0, this.speed * 0.6);
    }
    const turbo = this.boost > 0 || this.comet > 0 || this.dashT > 0;
    if (turbo && !stunned) target = this.maxSpeed;
    const rate = target > this.speed ? ACCEL * (turbo ? 4 : 1) : (ctl.back ? 40 : stunned ? 30 : 10);
    this.speed += Math.max(-rate * dt, Math.min(rate * dt, target - this.speed));
    const tx = laneX(this.lane);
    const ds = DASH_SPEED * (mode.dashMul || 1) * dt;
    this.x += Math.max(-ds, Math.min(ds, tx - this.x));
    this.tilt *= Math.exp(-8 * dt);
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= 0 && this.vy <= 0 && this.y > -1.2 && mode.groundAt(this.x, this.z)) {
        this.y = 0; this.vy = 0; this.grounded = true;
      }
    } else if (!mode.groundAt(this.x, this.z)) {
      this.grounded = false; this.vy = 0;
    }
    this.z += this.speed * dt;
  }

  // spend energy on a forward burst that phases through obstacles
  dash() {
    if (this.energy < DASH_COST || this.dashT > 0) return false;
    this.energy -= DASH_COST;
    this.dashT = 0.75;
    sfx.boost();
    return true;
  }

  // returns true if the hit landed
  hit(stunTime = 1, slow = 0.25) {
    if (this.comet > 0 || this.ghost > 0 || this.mega > 0) return false;
    if (this.shield > 0) { this.shield = 0; this.ghost = 0.6; sfx.bump(); return false; }
    this.stun = Math.max(this.stun, stunTime);
    this.speed *= slow;
    sfx.hit();
    return true;
  }

  syncMesh(dt, t) {
    this.group.position.set(this.x, this.y, this.z);
    this.group.scale.setScalar(this.scale);
    if (this.stun > 0) this.spin += dt * 16; else this.spin = (this.spin % (Math.PI * 2)) * Math.exp(-10 * dt);
    this.group.rotation.y = this.spin + (laneX(this.lane) - this.x) * 0.08;
    this.body.rotation.z = this.tilt * 0.25;
    this.body.rotation.x = this.grounded ? -Math.min(0.06, Math.max(0, this.speed - 20) * 0.004) : -this.vy * 0.02;
    for (const w of this.wheels) w.rotation.x += this.speed * dt * 2;
    this.body.position.y = this.grounded ? Math.abs(Math.sin(t * 22)) * 0.04 * Math.min(1, Math.abs(this.speed) / 10) : 0;
    this.driver.rotation.z = this.tilt * 0.3;
    const fire = this.boost > 0 || this.dashT > 0 || this.comet > 0;
    for (const f of this.flames) {
      f.visible = fire;
      if (fire) { f.scale.set(1, 1, 0.8 + Math.random() * 0.8 + (this.dashT > 0 ? 0.8 : 0)); f.material.color.set(this.comet > 0 ? 0xffb020 : this.dashT > 0 ? 0xb0f0ff : 0x74c0fc); }
    }
    this.shieldMesh.visible = this.shield > 0;
    this.aura.visible = this.comet > 0 || this.dashT > 0;
    this.aura.material.color.set(this.comet > 0 ? 0xffd43b : 0x66e0ff);
    this.aura.material.opacity = 0.16 + Math.sin(t * 20) * 0.06;
    this.underglow.material.opacity = this.out ? 0 : 0.45 + (this.dashT > 0 ? 0.4 : 0);
    this.group.visible = !this.out && !(this.ghost > 0 && Math.floor(t * 12) % 2 === 0);
    this.marker.position.y = 4.2 + Math.sin(t * 4 + this.idx) * 0.2;
    this.marker.rotation.y += dt * 2;
    this.blob.visible = !this.out && this.y > -2;
    this.blob.position.set(this.x, 0.04, this.z);
    this.blob.scale.setScalar(this.scale * Math.max(0.4, 1 - Math.max(0, this.y) * 0.12));
  }

  dispose(scene) { scene.remove(this.group); scene.remove(this.blob); }
}

// Bumps between karts. A kart dashing into an occupied lane is bounced back to its old lane;
// a faster kart ramming from behind shoves the one in front.
// onBump(back, front, rel, attacker): attacker is whoever started the bump (or null).
export function collideKarts(karts, onBump, mul = 1) {
  for (let i = 0; i < karts.length; i++) {
    const a = karts[i];
    if (a.out || a.ghost > 0 || a.falling) continue;
    for (let j = i + 1; j < karts.length; j++) {
      const b = karts[j];
      if (b.out || b.ghost > 0 || b.falling) continue;
      const rr = 1.15 * (a.scale + b.scale) / 2;
      const dx = b.x - a.x, dz = b.z - a.z;
      if (Math.abs(dx) > rr * 1.9 || Math.abs(dz) > rr * 4 || Math.abs(a.y - b.y) > 1.3) continue;
      const heavyA = a.mega > 0 || a.comet > 0, heavyB = b.mega > 0 || b.comet > 0;
      const aDash = a.laneDashing, bDash = b.laneDashing;
      let bumped = false, attacker = null;
      if ((aDash || bDash) && Math.abs(dz) < rr * 3.6) {
        attacker = aDash && !bDash ? a : bDash && !aDash ? b : null;
        if (aDash && !heavyA) a.lane = a.prevLane;
        if (bDash && !heavyB) b.lane = b.prevLane;
        a.tilt = dx > 0 ? 1.5 : -1.5; b.tilt = -a.tilt;
        bumped = true;
      }
      const [back, front] = a.z < b.z ? [a, b] : [b, a];
      let rel = 0;
      if (Math.abs(dx) < rr * 1.5) {
        rel = back.speed - front.speed;
        if (rel > 0) {
          front.speed += rel * 0.75 * mul; back.speed -= rel * 0.7;
          if (back.mega > 0 || back.comet > 0) front.hit(0.8, 0.6);
          if (rel > 1.2 || back.dashT > 0) attacker = back;
        }
        back.z = Math.min(back.z, front.z - rr * 3.9);
        bumped = true;
      }
      if (bumped) onBump(back, front, Math.max(0, rel), attacker);
    }
  }
}
