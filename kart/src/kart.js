// A glossy little kart that runs in lanes: hold go/back for speed, dash between lanes, hop,
// and spend energy on the Action button (Dash burst or Zap).
import * as THREE from 'three';
import { sfx } from './audio.js';
import { buildKartModel } from './kartmodel.js';

// the lane layout and driving numbers live in course.js (no three.js there, so Node can test them)
import { LANES, LANE_W, laneX, BASE_MAX, GRAVITY, JUMP_V, LANE_SPEED as DASH_SPEED, BOOST_MUL, ACCEL, FLIP_TIME, FLIP_GRACE } from './course.js';
export { LANES, LANE_W, laneX, BASE_MAX };

export const DASH_COST = 30;
export const ZAP_COST = 50;
export const ENERGY_REGEN = 5;

export const PLAYER_COLORS = [0xff3d6e, 0x3d9bff, 0xffc61a, 0x3ddc84, 0xb36bff, 0xff8a1f, 0x1fd1e0, 0xff7ac3, 0xa9e34b, 0xf1f3f5];
export const PLAYER_CSS = ['#ff3d6e', '#3d9bff', '#ffc61a', '#3ddc84', '#b36bff', '#ff8a1f', '#1fd1e0', '#ff7ac3', '#a9e34b', '#f1f3f5'];
export const PAINT_NAMES = ['Cherry', 'Ocean', 'Sunny', 'Mint', 'Grape', 'Tangerine', 'Aqua', 'Bubblegum', 'Lime', 'Pearl'];
// boost/dash trail colours: a function of time so rainbow can cycle (hex numbers)
export const TRAILS = {
  classic: { name: 'Classic', icon: '💨', col: (t, k) => (k.comet ? 0xffb020 : k.dashT > 0 ? 0x66e8ff : 0x74c0fc) },
  flame: { name: 'Flame', icon: '🔥', col: (t) => [0xff3b1f, 0xff8a1f, 0xffd43b][Math.floor(t * 12) % 3] },
  sparkle: { name: 'Sparkle', icon: '✨', col: (t) => [0xffffff, 0xffe066, 0xfff3bf][Math.floor(t * 15) % 3] },
  bubbles: { name: 'Bubbles', icon: '🫧', col: (t) => [0x99e9f2, 0xfcc2d7, 0xd0bfff][Math.floor(t * 9) % 3] },
  rainbow: { name: 'Rainbow', icon: '🌈', col: (t) => [0xff3d6e, 0xff8a1f, 0xffd43b, 0x3ddc84, 0x3d9bff, 0xb36bff][Math.floor(t * 10) % 6] },
};

// ---------------------------------------------------------------- kart classes
// Each class is a go-kart with its own look (kartmodel.js) and handling.
export const CLASSES = {
  allround: { name: 'All-rounder', icon: '🏎️', speed: 1.02, lane: 1.05, mass: 1.05, regen: 1.05, jump: 1, zap: 1, desc: 'Good at everything.' },
  racer: { name: 'Racer', icon: '⚡', speed: 1.025, lane: 1.2, mass: 0.7, regen: 1, jump: 1, zap: 1, desc: 'Fastest and nimblest, but gets shoved around.' },
  bruiser: { name: 'Bruiser', icon: '🛡️', speed: 1.0, lane: 1.0, mass: 1.7, regen: 1.2, jump: 0.95, zap: 1, desc: 'Heavy: wins every bump and shrugs off hits.' },
  techie: { name: 'Techie', icon: '🔋', speed: 0.99, lane: 1, mass: 0.95, regen: 1.5, jump: 1, zap: 1.35, desc: 'Energy recharges 50% faster and Zaps reach further.' },
  hopper: { name: 'Hopper', icon: '🦘', speed: 0.98, lane: 1.05, mass: 0.9, regen: 1, jump: 1.18, zap: 1, desc: 'Jumps higher, and air tricks give a bigger boost.' },
};
export const CLASS_IDS = Object.keys(CLASSES);

const KG = {};
function kartGeos() {
  if (KG.ready) return KG;
  KG.ready = true;
  KG.flame = new THREE.ConeGeometry(0.2, 1.0, 10).rotateX(-Math.PI / 2);
  KG.flame.userData.shared = true;
  KG.flameMat = new THREE.MeshBasicMaterial({ color: 0x74e0ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  return KG;
}

export class Kart {
  // style: { paint: index into PLAYER_COLORS, trail: TRAILS key, horn: HORNS key } (players pick these freely)
  constructor(scene, idx, name, isBot = false, cls = 'allround', style = null) {
    this.idx = idx;
    this.name = name;
    this.isBot = isBot;
    this.cls = CLASSES[cls] ? cls : 'allround';
    this.stats = CLASSES[this.cls];
    const paint = style && Number.isInteger(style.paint) && style.paint >= 0 && style.paint < PLAYER_COLORS.length ? style.paint : idx % PLAYER_COLORS.length;
    this.paint = paint;
    this.color = PLAYER_COLORS[paint];
    this.css = PLAYER_CSS[paint];
    this.trailStyle = style && TRAILS[style.trail] ? style.trail : 'classic';
    this.horn = style && style.horn ? String(style.horn) : 'beep';
    this.matchScore = 0;
    this.handicapMul = 1;
    this.buildMesh(scene);
    this.resetState();
  }

  resetState() {
    this.z = 0; this.prevZ = 0; this.x = 0; this.lane = 2; this.prevLane = 2; this.y = 0; this.vy = 0; this.speed = 0;
    this.grounded = true;
    this.boost = 0; this.stun = 0; this.shield = 0; this.mega = 0; this.ghost = 0; this.magnet = 0; this.comet = 0;
    this.dashT = 0; this.energy = 40; this.zapFx = 0; this.immune = 0; this.trick = 0; this.trickDone = 0;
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
    const cls = CLASSES[this.cls] || CLASSES.allround;
    const km = buildKartModel(this.cls, c, this.idx);
    body.add(km.group);
    this.wheels = km.wheels;
    this.roofY = km.roofY;
    this.driver = new THREE.Group(); this.driver.position.set(0, this.roofY, 0); body.add(this.driver);
    this.flames = [];
    for (const sx of [-0.4, 0.4]) {
      const f = new THREE.Mesh(G.flame, G.flameMat.clone()); f.position.set(sx, 0.7, -km.rearZ - 0.3); f.visible = false; body.add(f);
      this.flames.push(f);
    }
    // crown for the match leader
    const crown = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd43b, metalness: 1, roughness: 0.18, emissive: 0x5c3b00, side: THREE.DoubleSide });
    crown.add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 16, 1, true), gold));
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 8), gold);
      const a = (i / 5) * Math.PI * 2;
      sp.position.set(Math.cos(a) * 0.38, 0.28, Math.sin(a) * 0.38); crown.add(sp);
    }
    crown.position.set(0, 0.25, 0); crown.visible = false;
    this.driver.add(crown);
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
    let m = BASE_MAX * this.stats.speed * this.speedMul * this.handicapMul * this.carryMul;
    if (this.boost > 0) m *= BOOST_MUL;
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
    this.energy = Math.min(100, this.energy + ENERGY_REGEN * this.stats.regen * (mode.regenMul || 1) * dt);
    this.scale += ((this.mega > 0 ? 1.55 : 1) - this.scale) * Math.min(1, dt * 6);
    const stunned = this.stun > 0;
    if (stunned) this.stun -= dt;
    if (!stunned && !this.falling) {
      if (ctl.left && this.lane > 0) { this.prevLane = this.lane; this.lane--; this.tilt = -1; if (!this.isBot) sfx.dash(); }
      if (ctl.right && this.lane < LANES - 1) { this.prevLane = this.lane; this.lane++; this.tilt = 1; if (!this.isBot) sfx.dash(); }
      if (ctl.jump && this.grounded) { this.vy = JUMP_V * this.stats.jump; this.grounded = false; this.trick = 0; this.trickDone = 0; if (!this.isBot) sfx.hop(); }
      else if (ctl.jump && !this.grounded && !this.falling && this.trick <= 0 && this.y > 0.6) { this.trick = FLIP_TIME; if (!this.isBot) sfx.dash(); }
      if (ctl.action) mode.action(this);
    }
    this.braking = !!ctl.back && !ctl.go; // the tutorial's brake lesson reads this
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
    const ds = DASH_SPEED * this.stats.lane * (mode.dashMul || 1) * dt;
    this.x += Math.max(-ds, Math.min(ds, tx - this.x));
    this.tilt *= Math.exp(-8 * dt);
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.trick > 0) { this.trick -= dt; if (this.trick <= 0) this.trickDone++; }
      if (this.y <= 0 && this.vy <= 0 && this.y > -1.2 && mode.groundAt(this.x, this.z)) {
        this.y = 0; this.vyLand = this.vy; this.vy = 0; this.grounded = true;
        this.land(mode);
      }
    } else if (!mode.groundAt(this.x, this.z)) {
      this.grounded = false; this.vy = 0;
    }
    this.z += this.speed * dt;
  }

  // landing: a finished air trick gives a boost, landing mid-trick makes you stumble
  land(mode) {
    // a puff of dust where the wheels touch down
    if (mode.game && mode.game.particles && this.vyLand < -6) mode.game.particles.emit(this.x, 0.3, this.z - 0.5, 0xd9d2c5, 7, 3.5, 1.2);
    if (this.trick > 0 && this.trick <= FLIP_GRACE) { this.trick = 0; this.trickDone++; } // all but round: it counts
    if (this.trick > 0) { this.trick = 0; this.trickDone = 0; this.stun = Math.max(this.stun, 0.35); this.speed *= 0.6; if (!this.isBot) sfx.bad(); mode.onTrick && mode.onTrick(this, -1); return; }
    if (this.trickDone > 0) {
      const n = this.trickDone;
      this.boost = Math.max(this.boost, (0.7 + 0.4 * (n - 1)) * (this.cls === 'hopper' ? 1.2 : 1));
      this.energy = Math.min(100, this.energy + 8 * n);
      sfx.boost();
      mode.onTrick && mode.onTrick(this, n);
    } else if (!this.isBot) sfx.land();
    this.trickDone = 0;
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
    const tough = this.stats.mass > 1.5 ? 0.6 : 1;
    this.stun = Math.max(this.stun, stunTime * tough);
    this.speed *= slow;
    sfx.hit();
    return true;
  }

  syncMesh(dt, t) {
    this.group.position.set(this.x, this.y, this.z);
    this.group.scale.setScalar(this.scale);
    if (this.stun > 0) this.spin += dt * 16; else this.spin = (this.spin % (Math.PI * 2)) * Math.exp(-10 * dt);
    this.group.rotation.y = this.spin + (laneX(this.lane) - this.x) * 0.08;
    this.body.rotation.z = this.tilt * 0.25 + (this.trick > 0 ? (1 - this.trick / FLIP_TIME) * Math.PI * 2 : 0);
    this.body.rotation.x = this.grounded ? -Math.min(0.06, Math.max(0, this.speed - 20) * 0.004) : -this.vy * 0.02;
    for (const w of this.wheels) w.rotation.x += this.speed * dt * 2;
    // front wheels steer into lane changes
    const fw = this.wheels[0]; fw.rotation.order = 'YXZ'; fw.rotation.y = Math.max(-0.45, Math.min(0.45, (laneX(this.lane) - this.x) * 0.16));
    this.body.position.y = this.grounded ? Math.abs(Math.sin(t * 22)) * 0.04 * Math.min(1, Math.abs(this.speed) / 10) : 0;
    // squash on landing, stretch on take-off (looked up from grounded changes so guests see it too)
    if (this.grounded && this._air) this.squash = 1;
    this._air = !this.grounded;
    this.squash = (this.squash || 0) * Math.exp(-9 * dt);
    const stretch = this.grounded ? 0 : Math.max(-0.08, Math.min(0.12, this.vy * 0.012));
    const sq = this.squash * Math.cos(this.squash * 7) * 0.22 + stretch;
    this.body.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
    // driver: leans into lane changes, ducks on landing, wobbles when stunned, sits back on boost
    this.driver.rotation.z = this.tilt * 0.3 + (this.stun > 0 ? Math.sin(t * 28) * 0.25 : 0);
    this.driver.rotation.x = (this.boost > 0 || this.dashT > 0 ? -0.18 : 0) + this.squash * 0.25;
    const fire = this.boost > 0 || this.dashT > 0 || this.comet > 0;
    for (const f of this.flames) {
      f.visible = fire;
      if (fire) { f.scale.set(1, 1, 0.8 + Math.random() * 0.8 + (this.dashT > 0 ? 0.8 : 0)); f.material.color.set(this.comet > 0 ? 0xffb020 : this.dashT > 0 ? 0xb0f0ff : 0x74c0fc); }
    }
    this.shieldMesh.visible = this.shield > 0;
    this.aura.visible = this.comet > 0 || this.dashT > 0;
    this.aura.material.color.set(this.comet > 0 ? 0xffd43b : 0x66e0ff);
    this.aura.material.opacity = 0.16 + Math.sin(t * 20) * 0.06;
    this.group.visible = !this.out && !(this.ghost > 0 && Math.floor(t * 12) % 2 === 0);
    this.marker.position.y = 4.2 + Math.sin(t * 4 + this.idx) * 0.2;
    this.marker.rotation.y += dt * 2;
    this.marker.visible = !this.isBot || !!this.teamMark;
    this.blob.visible = !this.out && this.y > -2;
    this.blob.position.set(this.x, 0.04, this.z);
    this.blob.scale.setScalar(this.scale * Math.max(0.4, 1 - Math.max(0, this.y) * 0.12));
  }

  dispose(scene) {
    scene.remove(this.group); scene.remove(this.blob);
    for (const root of [this.group, this.blob]) root.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
    });
  }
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
        // the heavier kart holds its line in a side bash
        if (aDash && !heavyA && !(a.stats.mass > b.stats.mass * 1.3)) a.lane = a.prevLane;
        if (bDash && !heavyB && !(b.stats.mass > a.stats.mass * 1.3)) b.lane = b.prevLane;
        a.tilt = dx > 0 ? 1.5 : -1.5; b.tilt = -a.tilt;
        bumped = true;
      }
      const [back, front] = a.z < b.z ? [a, b] : [b, a];
      let rel = 0;
      if (Math.abs(dx) < rr * 1.5) {
        rel = back.speed - front.speed;
        if (rel > 0) {
          const mr = back.stats.mass / front.stats.mass;
          front.speed += rel * 0.75 * mul * Math.min(1.6, mr); back.speed -= rel * 0.7 / Math.max(0.6, mr);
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
