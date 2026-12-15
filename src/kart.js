// A cute glossy kart that runs in lanes: hold go/back for speed, dash between lanes, hop.
import * as THREE from 'three';
import { mesh } from './world.js';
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

export const PLAYER_COLORS = [0xff3d6e, 0x3d9bff, 0xffc61a, 0x3ddc84, 0xb36bff, 0xff8a1f, 0x1fd1e0, 0xff7ac3, 0xa9e34b, 0xf1f3f5];
export const PLAYER_CSS = ['#ff3d6e', '#3d9bff', '#ffc61a', '#3ddc84', '#b36bff', '#ff8a1f', '#1fd1e0', '#ff7ac3', '#a9e34b', '#f1f3f5'];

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
    this.z = 0; this.x = 0; this.lane = 2; this.prevLane = 2; this.y = 0; this.vy = 0; this.speed = 0;
    this.grounded = true;
    this.boost = 0; this.stun = 0; this.shield = 0; this.mega = 0; this.ghost = 0; this.magnet = 0; this.comet = 0;
    this.out = false; this.falling = false; this.finished = false;
    this.speedMul = 1; this.coinBonus = 0;
    this.scale = 1; this.spin = 0; this.tilt = 0;
    this.lastHitBy = null; this.lastHitTime = -99;
    this.botMemo = {};
    this.group.visible = true;
  }

  buildMesh(scene) {
    const g = new THREE.Group();
    const body = new THREE.Group();
    g.add(body);
    const c = this.color;
    // rounded tub body
    const tub = mesh(new THREE.CapsuleGeometry(0.85, 1.3, 6, 16), c);
    tub.rotation.x = Math.PI / 2; tub.scale.set(1.05, 1, 0.55); tub.position.y = 0.75; body.add(tub);
    const nose = mesh(new THREE.SphereGeometry(0.7, 20, 14), c);
    nose.scale.set(1.1, 0.55, 0.9); nose.position.set(0, 0.7, 1.25); body.add(nose);
    const bumper = mesh(new THREE.CapsuleGeometry(0.22, 1.5, 4, 12), 0xf1f3f5);
    bumper.rotation.z = Math.PI / 2; bumper.position.set(0, 0.5, 1.95); body.add(bumper);
    const stripe = mesh(new THREE.BoxGeometry(0.35, 0.06, 2.2), 0xffffff);
    stripe.position.set(0, 1.21, 0.2); body.add(stripe);
    const seat = mesh(new THREE.CapsuleGeometry(0.5, 0.4, 4, 12), 0x343a40); seat.position.set(0, 1.15, -0.55); body.add(seat);
    const wing = mesh(new THREE.BoxGeometry(2, 0.14, 0.55), c); wing.position.set(0, 1.55, -1.3); body.add(wing);
    for (const sx of [-0.7, 0.7]) { const p = mesh(new THREE.BoxGeometry(0.12, 0.5, 0.12), 0x343a40); p.position.set(sx, 1.25, -1.25); body.add(p); }
    const pipe = mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 12), 0xadb5bd, { opts: { metalness: 0.8, roughness: 0.25 } });
    pipe.rotation.x = Math.PI / 2; pipe.position.set(0.45, 0.6, -1.45); body.add(pipe);
    // driver: a round little buddy with a helmet and big eyes
    const driver = new THREE.Group(); driver.position.set(0, 1.35, -0.35); body.add(driver);
    const torso = mesh(new THREE.SphereGeometry(0.45, 18, 14), 0xffffff); torso.scale.set(1, 1.1, 0.9); driver.add(torso);
    const head = mesh(new THREE.SphereGeometry(0.58, 24, 18), 0xffe0bd); head.position.y = 0.8; driver.add(head);
    const helmet = mesh(new THREE.SphereGeometry(0.64, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), c);
    helmet.position.y = 0.85; helmet.rotation.x = -0.25; driver.add(helmet);
    const visor = mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 24, Math.PI), 0xffffff);
    visor.position.set(0, 0.95, 0.28); visor.rotation.x = -0.2; driver.add(visor);
    for (const sx of [-0.2, 0.2]) {
      const eye = mesh(new THREE.SphereGeometry(0.15, 14, 10), 0xffffff, { cast: false }); eye.scale.set(0.8, 1.15, 0.5); eye.position.set(sx, 0.78, 0.5); driver.add(eye);
      const pupil = mesh(new THREE.SphereGeometry(0.08, 10, 8), 0x1b1b2f, { cast: false }); pupil.position.set(sx, 0.78, 0.57); driver.add(pupil);
      const glint = mesh(new THREE.SphereGeometry(0.03, 6, 4), 0xffffff, { cast: false }); glint.position.set(sx + 0.03, 0.83, 0.62); driver.add(glint);
    }
    const cheekGeo = new THREE.SphereGeometry(0.08, 8, 6);
    for (const sx of [-0.34, 0.34]) { const ch = mesh(cheekGeo, 0xff8fa3, { cast: false }); ch.scale.z = 0.4; ch.position.set(sx, 0.62, 0.46); driver.add(ch); }
    const armGeo = new THREE.CapsuleGeometry(0.12, 0.45, 4, 8);
    for (const sx of [-0.4, 0.4]) { const a = mesh(armGeo, 0xffffff); a.rotation.x = -1.1; a.position.set(sx, 0.05, 0.35); driver.add(a); }
    this.driver = driver;
    const tire = new THREE.CylinderGeometry(0.5, 0.5, 0.5, 20);
    this.wheels = [];
    for (const [x, z, r] of [[-1.0, 1.0, 0.85], [1.0, 1.0, 0.85], [-1.05, -0.95, 1], [1.05, -0.95, 1]]) {
      const w = mesh(tire, 0x22252b, { opts: { roughness: 0.8 } });
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.5 * r, z); w.scale.set(r, 1, r);
      const hub = mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.54, 12), 0xffd43b, { cast: false, opts: { metalness: 0.6, roughness: 0.3 } });
      w.add(hub);
      body.add(w); this.wheels.push(w);
    }
    const crown = new THREE.Group();
    const gold = { metalness: 0.9, roughness: 0.2 };
    crown.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 16, 1, true), 0xffd43b, { opts: { ...gold, side: THREE.DoubleSide } }));
    for (let i = 0; i < 5; i++) {
      const sp = mesh(new THREE.ConeGeometry(0.11, 0.32, 8), 0xffd43b, { opts: gold });
      const a = (i / 5) * Math.PI * 2;
      sp.position.set(Math.cos(a) * 0.38, 0.28, Math.sin(a) * 0.38); crown.add(sp);
    }
    crown.position.set(0, 1.55, 0); crown.visible = false;
    driver.add(crown);
    this.crown = crown;
    const shield = new THREE.Mesh(new THREE.SphereGeometry(2.1, 24, 16), new THREE.MeshStandardMaterial({ color: 0x74c0fc, transparent: true, opacity: 0.3, roughness: 0.1, depthWrite: false }));
    shield.position.y = 1.2; shield.visible = false; g.add(shield);
    this.shieldMesh = shield;
    const aura = new THREE.Mesh(new THREE.SphereGeometry(2.2, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
    aura.position.y = 1.1; aura.visible = false; g.add(aura);
    this.aura = aura;
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.75, 4), new THREE.MeshBasicMaterial({ color: c }));
    marker.rotation.x = Math.PI; marker.position.y = 4.2;
    g.add(marker);
    this.marker = marker;
    const blob = new THREE.Mesh(new THREE.CircleGeometry(1.4, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    scene.add(blob);
    this.blob = blob;
    this.body = body;
    this.group = g;
    scene.add(g);
  }

  place(lane, z) {
    this.resetState();
    this.lane = this.prevLane = lane; this.x = laneX(lane); this.z = z;
    this.syncMesh(0, 0);
  }

  get maxSpeed() {
    let m = BASE_MAX * this.speedMul * this.handicapMul * (1 + this.coinBonus);
    if (this.boost > 0) m *= 1.4;
    if (this.comet > 0) m *= 1.75;
    return m;
  }

  update(dt, ctl, mode) {
    for (const t of ['boost', 'shield', 'mega', 'ghost', 'magnet', 'comet']) this[t] = Math.max(0, this[t] - dt);
    this.scale += ((this.mega > 0 ? 1.55 : 1) - this.scale) * Math.min(1, dt * 6);
    const stunned = this.stun > 0;
    if (stunned) this.stun -= dt;
    if (!stunned && !this.falling) {
      if (ctl.left && this.lane > 0) { this.prevLane = this.lane; this.lane--; this.tilt = -1; sfx.dash(); }
      if (ctl.right && this.lane < LANES - 1) { this.prevLane = this.lane; this.lane++; this.tilt = 1; sfx.dash(); }
      if (ctl.jump && this.grounded) { this.vy = JUMP_V; this.grounded = false; sfx.hop(); }
    }
    let target = 0;
    if (!stunned && !this.falling) {
      if (ctl.go) target = this.maxSpeed;
      else if (ctl.back) target = this.speed > 1 ? 0 : -6;
      else target = Math.max(0, this.speed * 0.6);
    }
    const turbo = this.boost > 0 || this.comet > 0;
    if (turbo && !stunned) target = this.maxSpeed;
    const rate = target > this.speed ? ACCEL * (turbo ? 3 : 1) : (ctl.back ? 40 : stunned ? 30 : 10);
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
    this.body.rotation.x = this.grounded ? 0 : -this.vy * 0.02;
    for (const w of this.wheels) w.rotation.x += this.speed * dt * 2;
    this.body.position.y = this.grounded ? Math.abs(Math.sin(t * 22)) * 0.04 * Math.min(1, Math.abs(this.speed) / 10) : 0;
    this.driver.rotation.z = this.tilt * 0.3;
    this.shieldMesh.visible = this.shield > 0;
    this.aura.visible = this.comet > 0 || this.boost > 0;
    this.aura.material.color.set(this.comet > 0 ? 0xffd43b : 0x74c0fc);
    this.aura.material.opacity = 0.18 + Math.sin(t * 20) * 0.08;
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
export function collideKarts(karts, onBump, mul = 1) {
  for (let i = 0; i < karts.length; i++) {
    const a = karts[i];
    if (a.out || a.ghost > 0 || a.falling) continue;
    for (let j = i + 1; j < karts.length; j++) {
      const b = karts[j];
      if (b.out || b.ghost > 0 || b.falling) continue;
      const rr = 1.1 * (a.scale + b.scale) / 2;
      const dx = b.x - a.x, dz = b.z - a.z;
      if (Math.abs(dx) > rr * 1.7 || Math.abs(dz) > rr * 2.1 || Math.abs(a.y - b.y) > 1.3) continue;
      const heavyA = a.mega > 0 || a.comet > 0, heavyB = b.mega > 0 || b.comet > 0;
      const aDash = Math.abs(laneX(a.lane) - a.x) > 0.3, bDash = Math.abs(laneX(b.lane) - b.x) > 0.3;
      let bumped = false;
      if ((aDash || bDash) && Math.abs(dz) < rr * 1.7) {
        if (aDash && !heavyA) a.lane = a.prevLane;
        if (bDash && !heavyB) b.lane = b.prevLane;
        a.tilt = dx > 0 ? 1.5 : -1.5; b.tilt = -a.tilt;
        bumped = true;
      }
      const [back, front] = a.z < b.z ? [a, b] : [b, a];
      let rel = 0;
      if (Math.abs(dx) < rr * 1.2) {
        rel = back.speed - front.speed;
        if (rel > 0) {
          front.speed += rel * 0.75 * mul; back.speed -= rel * 0.7;
          if (back.mega > 0 || back.comet > 0) front.hit(0.8, 0.6);
        }
        back.z = Math.min(back.z, front.z - rr * 2.1);
        bumped = true;
      }
      if (bumped) onBump(back, front, Math.max(0, rel));
    }
  }
}
