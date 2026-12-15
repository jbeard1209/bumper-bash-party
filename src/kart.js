// A cartoon kart with arcade physics: grip, hop, drift mini-turbos, bumps.
import * as THREE from 'three';
import { mesh, toon, withOutline } from './world.js';
import { sfx } from './audio.js';

export const KART_RADIUS = 1.15;
const GRAVITY = 24;
const BASE_MAX = 24;
const ACCEL = 26;
const TURN = 2.5;

export const PLAYER_COLORS = [0xff4d6d, 0x4dabf7, 0xffd43b, 0x69db7c, 0xda77f2, 0xff922b, 0x3bc9db, 0xf783ac];
export const PLAYER_CSS = ['#ff4d6d', '#4dabf7', '#ffd43b', '#69db7c', '#da77f2', '#ff922b', '#3bc9db', '#f783ac'];

const tmp = new THREE.Vector3();

export class Kart {
  constructor(scene, idx, name, isBot = false) {
    this.idx = idx;
    this.name = name;
    this.isBot = isBot;
    this.color = PLAYER_COLORS[idx % PLAYER_COLORS.length];
    this.css = PLAYER_CSS[idx % PLAYER_CSS.length];
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.y = 0; this.vy = 0;
    this.grounded = true;
    this.matchScore = 0;
    this.buildMesh(scene);
    this.resetState();
  }

  resetState() {
    this.vel.set(0, 0, 0); this.vy = 0; this.y = 0; this.grounded = true;
    this.drifting = false; this.driftDir = 0; this.driftCharge = 0; this.hopHeld = false;
    this.boost = 0; this.stun = 0; this.shield = 0; this.mega = 0; this.ghost = 0;
    this.item = null; this.itemCount = 0;
    this.out = false; this.falling = false;
    this.speedMul = 1; this.handicapMul = 1;
    this.lastHitBy = null; this.lastHitTime = -99;
    this.scale = 1;
    this.spin = 0;
    this.offroad = false;
    this.botMemo = {};
    this.group.visible = true;
  }

  buildMesh(scene) {
    const g = new THREE.Group();
    const body = new THREE.Group();
    g.add(body);
    const c = this.color;
    const base = mesh(new THREE.BoxGeometry(1.7, 0.5, 2.5), c, { outline: 1.06 }); base.position.y = 0.55; body.add(base);
    const nose = mesh(new THREE.BoxGeometry(1.3, 0.35, 0.8), c, { outline: 1.08 }); nose.position.set(0, 0.5, 1.45); body.add(nose);
    const bumper = mesh(new THREE.CapsuleGeometry(0.22, 1.4, 4, 8), 0xffffff, { outline: 1.1 });
    bumper.rotation.z = Math.PI / 2; bumper.position.set(0, 0.45, 1.9); body.add(bumper);
    const seat = mesh(new THREE.BoxGeometry(1.0, 0.7, 0.4), 0x343a40); seat.position.set(0, 1.0, -0.65); body.add(seat);
    const spoilerPole = mesh(new THREE.BoxGeometry(0.15, 0.6, 0.15), 0x343a40); spoilerPole.position.set(0, 1.0, -1.15); body.add(spoilerPole);
    const spoiler = mesh(new THREE.BoxGeometry(1.8, 0.12, 0.5), c, { outline: 1.1 }); spoiler.position.set(0, 1.35, -1.2); body.add(spoiler);
    // driver
    const torso = mesh(new THREE.CapsuleGeometry(0.38, 0.35, 4, 8), 0xffffff, { outline: 1.08 }); torso.position.set(0, 1.25, -0.35); body.add(torso);
    const head = mesh(new THREE.SphereGeometry(0.55, 16, 12), c, { outline: 1.06 }); head.position.set(0, 1.95, -0.3); body.add(head);
    const visor = mesh(new THREE.SphereGeometry(0.42, 14, 10, -Math.PI / 2.6, Math.PI / 1.3, Math.PI / 3.2, Math.PI / 3), 0x1b1b2f);
    visor.position.set(0, 1.95, -0.22); body.add(visor);
    const shine = mesh(new THREE.SphereGeometry(0.1, 8, 6), 0xffffff, { cast: false }); shine.position.set(0.18, 2.12, 0.18); body.add(shine);
    const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.4, 14);
    this.wheels = [];
    for (const [x, z] of [[-0.95, 0.85], [0.95, 0.85], [-0.95, -0.85], [0.95, -0.85]]) {
      const w = mesh(wheel, 0x212529, { outline: 1.08 });
      w.rotation.z = Math.PI / 2; w.position.set(x, 0.42, z);
      const hub = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 8), 0xdee2e6, { cast: false });
      w.add(hub);
      body.add(w); this.wheels.push(w);
    }
    // crown for the match leader
    const crown = new THREE.Group();
    const band = mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 10, 1, true), 0xffd43b, { opts: { side: THREE.DoubleSide, emissive: 0x664400 } });
    crown.add(band);
    for (let i = 0; i < 5; i++) {
      const sp = mesh(new THREE.ConeGeometry(0.12, 0.35, 5), 0xffd43b, { opts: { emissive: 0x664400 } });
      const a = (i / 5) * Math.PI * 2;
      sp.position.set(Math.cos(a) * 0.4, 0.3, Math.sin(a) * 0.4); crown.add(sp);
    }
    crown.position.set(0, 2.65, -0.3); crown.visible = false;
    body.add(crown);
    this.crown = crown;
    // shield bubble
    const shield = new THREE.Mesh(new THREE.SphereGeometry(2, 20, 14), new THREE.MeshBasicMaterial({ color: 0x74c0fc, transparent: true, opacity: 0.3, depthWrite: false }));
    shield.position.y = 1.1; shield.visible = false; g.add(shield);
    this.shieldMesh = shield;
    // floating arrow marker so each player can find themselves
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.8, 4), new THREE.MeshBasicMaterial({ color: c }));
    marker.rotation.x = Math.PI; marker.position.y = 3.6;
    withOutline(marker, 1.2);
    g.add(marker);
    this.marker = marker;
    // ground shadow blob (visible even when shadows are off or kart is in the air)
    const blob = new THREE.Mesh(new THREE.CircleGeometry(1.3, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    scene.add(blob);
    this.blob = blob;
    this.body = body;
    this.group = g;
    scene.add(g);
  }

  place(x, z, heading) {
    this.resetState();
    this.pos.set(x, 0, z);
    this.heading = heading;
    this.syncMesh(0);
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get forward() { return tmp.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }

  update(dt, ctl, world, t) {
    const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
    const rightX = -Math.cos(this.heading), rightZ = Math.sin(this.heading);
    let vF = this.vel.x * fwdX + this.vel.z * fwdZ;
    let vR = this.vel.x * rightX + this.vel.z * rightZ;

    this.boost = Math.max(0, this.boost - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.mega = Math.max(0, this.mega - dt);
    this.ghost = Math.max(0, this.ghost - dt);
    this.scale += ((this.mega > 0 ? 1.6 : 1) - this.scale) * Math.min(1, dt * 6);

    const stunned = this.stun > 0;
    if (stunned) { this.stun -= dt; ctl = { throttle: 0, brake: 0, steer: 0, hop: false, hopPressed: false, itemPressed: false }; }

    let maxS = BASE_MAX * this.speedMul * this.handicapMul;
    if (this.mega > 0) maxS *= 1.06;
    if (this.offroad && this.boost <= 0) maxS *= 0.5;
    if (this.boost > 0) maxS *= 1.5;

    if (this.grounded) {
      if (this.boost > 0) vF += ACCEL * 2.2 * dt;
      else if (ctl.throttle) vF += ACCEL * dt * (vF < 0 ? 2 : 1);
      if (ctl.brake) vF -= (vF > 0.5 ? 40 : 16) * dt;
      if (!ctl.throttle && !ctl.brake && this.boost <= 0) vF *= Math.exp(-1.1 * dt);
      if (vF > maxS) vF -= (vF - maxS) * Math.min(1, 3 * dt);
      if (vF < -9) vF = -9;
      const grip = (this.drifting ? 2.2 : 9) * (world.grip ?? 1);
      vR *= Math.exp(-grip * dt);
    } else {
      vR *= Math.exp(-1 * dt);
    }

    // hop / drift
    if (ctl.hopPressed && this.grounded && !stunned) {
      this.vy = 7.5; this.grounded = false; this.hopHeld = true; sfx.hop();
    }
    if (!ctl.hop) this.hopHeld = false;

    // steering
    const steerAmt = Math.max(-1, Math.min(1, vF / 7));
    let turn;
    if (this.drifting) {
      turn = this.driftDir * (0.85 + 0.55 * ctl.steer * this.driftDir) * TURN * 1.05;
      this.driftCharge += dt * (0.8 + 0.6 * Math.max(0, ctl.steer * this.driftDir));
      vR += -this.driftDir * 5 * dt; // slide outward a bit
      if (!ctl.hop || vF < 7 || stunned) this.endDrift();
    } else {
      turn = ctl.steer * TURN * steerAmt * (this.grounded ? 1 : 0.6);
    }
    this.heading -= turn * dt;

    // landing kicks off a drift if hop is still held while steering
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      const ground = world.groundAt(this.pos.x, this.pos.z);
      if (ground && this.y <= 0 && this.vy <= 0 && this.y > -1.5) {
        this.y = 0; this.vy = 0; this.grounded = true;
        if (this.hopHeld && Math.abs(ctl.steer) > 0.3 && vF > 9 && !this.drifting) {
          this.drifting = true; this.driftDir = Math.sign(ctl.steer); this.driftCharge = 0;
        }
      }
    } else if (!world.groundAt(this.pos.x, this.pos.z)) {
      this.grounded = false; this.vy = 0; this.endDrift(true);
    }

    const nfX = Math.sin(this.heading), nfZ = Math.cos(this.heading);
    const nrX = -Math.cos(this.heading), nrZ = Math.sin(this.heading);
    this.vel.x = nfX * vF + nrX * vR;
    this.vel.z = nfZ * vF + nrZ * vR;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    world.applyBounds(this);
    this.syncMesh(dt, t);
  }

  endDrift(silent = false) {
    if (!this.drifting) return;
    this.drifting = false;
    if (!silent) {
      if (this.driftCharge > 1.7) { this.boost = Math.max(this.boost, 1.1); sfx.boost(); this.flash = 'orange'; }
      else if (this.driftCharge > 0.8) { this.boost = Math.max(this.boost, 0.55); sfx.boost(); this.flash = 'blue'; }
    }
    this.driftCharge = 0;
  }

  driftLevel() { return !this.drifting ? 0 : this.driftCharge > 1.7 ? 2 : this.driftCharge > 0.8 ? 1 : 0; }

  syncMesh(dt, t = 0) {
    this.group.position.set(this.pos.x, this.y, this.pos.z);
    this.group.scale.setScalar(this.scale);
    let yaw = this.heading;
    if (this.drifting) yaw -= this.driftDir * 0.4;
    if (this.stun > 0) this.spin += dt * 14; else this.spin *= 0.8;
    this.group.rotation.y = yaw + this.spin;
    const sp = this.speed;
    for (const w of this.wheels) w.rotation.x += sp * dt * 2;
    this.body.position.y = this.grounded ? Math.sin(t * 30) * 0.02 * Math.min(1, sp / 10) : 0;
    this.body.rotation.z = this.drifting ? this.driftDir * 0.08 : 0;
    this.shieldMesh.visible = this.shield > 0;
    if (this.shield > 0) this.shieldMesh.material.opacity = 0.2 + Math.sin(t * 10) * 0.08;
    this.group.visible = !(this.ghost > 0 && Math.floor(t * 12) % 2 === 0);
    this.marker.position.y = 3.6 + Math.sin(t * 4 + this.idx) * 0.2;
    this.marker.rotation.y += dt * 2;
    this.blob.visible = this.y > -2 && !this.out;
    this.blob.position.set(this.pos.x, 0.03, this.pos.z);
    const bs = this.scale * Math.max(0.4, 1 - Math.max(0, this.y) * 0.15);
    this.blob.scale.setScalar(bs);
  }

  setStun(time) {
    if (this.shield > 0 || this.ghost > 0) return false;
    this.stun = Math.max(this.stun, time);
    this.endDrift(true);
    return true;
  }

  useItem(game) {
    if (!this.item) return;
    const it = this.item;
    if (it === 'turbo' || it === 'triple') { this.boost = Math.max(this.boost, 1.3); sfx.boost(); }
    if (it === 'shield') { this.shield = 5; sfx.item(); }
    if (it === 'mega') { this.mega = 6; sfx.item(); }
    if (it === 'shock') game.shockwave(this);
    this.itemCount--;
    if (this.itemCount <= 0) { this.item = null; this.itemCount = 0; }
  }

  dispose(scene) {
    scene.remove(this.group);
    scene.remove(this.blob);
  }
}

export function collideKarts(karts, onBump, bumpMul = 1) {
  for (let i = 0; i < karts.length; i++) {
    const a = karts[i];
    if (a.out || a.ghost > 0 || a.y < -1.5) continue;
    for (let j = i + 1; j < karts.length; j++) {
      const b = karts[j];
      if (b.out || b.ghost > 0 || b.y < -1.5) continue;
      if (Math.abs(a.y - b.y) > 1.6) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const rr = KART_RADIUS * (a.scale + b.scale);
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      const ma = a.shield > 0 ? 1000 : (a.mega > 0 ? 3 : 1);
      const mb = b.shield > 0 ? 1000 : (b.mega > 0 ? 3 : 1);
      const overlap = rr - d;
      const ia = mb / (ma + mb), ib = ma / (ma + mb);
      a.pos.x -= nx * overlap * ia; a.pos.z -= nz * overlap * ia;
      b.pos.x += nx * overlap * ib; b.pos.z += nz * overlap * ib;
      const rel = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
      const closing = Math.max(0, -rel);
      // bumper-car bounce: always at least a little kick so bumps feel punchy
      const J = (closing * 1.6 + 7) * bumpMul / (1 / ma + 1 / mb);
      a.vel.x -= nx * J / ma; a.vel.z -= nz * J / ma;
      b.vel.x += nx * J / mb; b.vel.z += nz * J / mb;
      onBump(a, b, closing);
    }
  }
}
