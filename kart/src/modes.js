// The round types, all played on lane tracks. The main event is Star Chase: one glowing star,
// whoever holds it scores, everyone else hunts them. Twists change the track and rules,
// and Lava Escape and Hot Potato are party rounds in between.
import * as THREE from 'three';
import { LANES, LANE_W, laneX, ZAP_COST, DASH_COST } from './kart.js';
import { Track, OBST } from './track.js';
import { genChunk, lessonChunk, LESSONS, LESSON_ROW, COURSES, KART_FRONT, KART_BACK, KART_HALF_W, RAMP_V, BOOST_TIME, hopClearsWall } from './course.js';
import { mesh } from './world.js';
import { sfx } from './audio.js';

const at = (r, a, b) => a + r() * (b - a);
// Zap bolts reuse a few materials made once (a new material per zap meant a shader rebuild,
// a visible freeze in Safari). They are never disposed with a round.
export const BOLT_MATS = Array.from({ length: 6 }, () => {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.6, 2.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.userData.shared = true;
  return m;
});
let boltNext = 0;

class Mode {
  constructor(game, seed) {
    this.game = game;
    this.seed = seed ?? Math.floor(Math.random() * 1e9);
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.time = 0;
    this.duration = 45;
    this.scores = new Map();
    this.dashMul = 1;
    this.regenMul = 1;
    this.bolts = [];
    this.keepZ = 0; // road is always built at least this far (a hazard the flyover shows may sit past the usual 210)
    this.track = new Track(this.root, { seed: this.seed, gen: (r, ci, z0) => this.gen(r, ci, z0), theme: this.constructor.info.theme, finishZ: this.finishZ ?? null });
  }
  get timeLeft() { return Math.max(0, this.duration - this.time); }
  score(k) { return this.scores.get(k) || 0; }
  add(k, n) { this.scores.set(k, this.score(k) + n); }
  groundAt(x, z) { return this.track.groundAt(x, z); }
  standing(k) { return this.score(k); }
  isOver() { return this.time >= this.duration; }
  hudText(k) { return String(Math.floor(this.score(k))); }
  onBump() {}
  onCrash() {}
  onSpark(k, it) { k.energy = Math.min(100, k.energy + (it.value || 12)); }
  closeCall(k, it, over) {
    it.close = it.close || new Set();
    if (it.close.has(k)) return;
    it.close.add(k);
    k.energy = Math.min(100, k.energy + (over ? 6 : 4));
    if (!k.isBot) { this.game.particles.emit(k.x, 1.4, k.z, 0x66e8ff, 6, 3); this.game.popText && this.game.popText(k, over ? 'HOP +6⚡' : 'CLOSE CALL +4⚡'); }
  }
  // a finished air trick: Kart.land already gave the boost; this adds the flourish
  onTrick(k, n) {
    const g = this.game;
    if (n > 0) {
      g.particles.emit(k.x, 1.5, k.z, k.color, 10 + n * 6, 6);
      if (!k.isBot) g.popText && g.popText(k, n > 1 ? `TRICK x${n}! 🚀` : 'TRICK! 🚀');
    } else if (!k.isBot) g.popText && g.popText(k, 'WIPEOUT 💫');
  }

  // what is on each stretch of road comes from course.js (the same rules the dodge test drives)
  gen(r, ci, z0) { return genChunk(this.constructor.info.id, r, ci, z0); }

  spawn(karts) {
    const order = [2, 1, 3, 0, 4];
    karts.forEach((k, i) => k.place(order[i % 5], -Math.floor(i / 5) * 6));
    this.track.ensure(-40, Math.max(210, this.keepZ));
  }

  // where the pre-round flyover starts: the z of the thing this round is about (see flyover.js)
  flyFocus() { return 95; }

  frontZ(karts) { let m = -1e9; for (const k of karts) if (!k.out) m = Math.max(m, k.z); return m; }
  backZ(karts) { let m = 1e9; for (const k of karts) if (!k.out) m = Math.min(m, k.z); return m === 1e9 ? 0 : m; }

  update(dt, karts, t) {
    this.time += dt;
    this.track.ensure(this.backZ(karts) - 40, Math.max(this.frontZ(karts) + 210, this.keepZ));
    for (const k of karts) {
      if (k.out) continue;
      this.collideItems(k);
      if (k.y < -12 && !k.falling) this.onFall(k);
    }
    this.track.animate(t, dt);
    this.animRollers(dt);
    this.modeUpdate(dt, karts, t);
    this.updateBolts(dt);
  }
  modeUpdate() {}

  // ---- the Action button: Zap someone close if you can, otherwise Dash
  zapTarget(k) {
    let best = null, bd = 1e9;
    for (const o of this.game.karts) {
      if (o === k || o.out || o.falling) continue;
      const dz = o.z - k.z;
      if (dz < -1 || dz > 16 * (k.stats ? k.stats.zap : 1) || Math.abs(o.lane - k.lane) > 1) continue;
      if (dz < bd) { bd = dz; best = o; }
    }
    return best;
  }
  action(k) {
    const t = k.energy >= ZAP_COST ? this.zapTarget(k) : null;
    if (t) {
      k.energy -= ZAP_COST;
      this.addBolt(k, t);
      this.game.netEvent('zap', k.idx, t.idx);
      sfx.shock();
      this.onZap(k, t);
    } else k.dash();
  }
  onZap(k, t) { if (t.hit(0.7, 0.45)) this.onCrash(t); }
  addBolt(a, b) {
    // a fixed set of bolt meshes per round, reused: no new GPU buffers when someone zaps
    const i = boltNext++ % BOLT_MATS.length;
    if (!this.boltMeshes) this.boltMeshes = [];
    let m = this.boltMeshes[i];
    if (!m) { m = this.boltMeshes[i] = new THREE.Mesh(new THREE.BufferGeometry(), BOLT_MATS[i]); m.frustumCulled = false; }
    this.bolts = this.bolts.filter((bo) => bo.mesh !== m);
    m.visible = true;
    this.root.add(m);
    this.bolts.push({ a, b, life: 0.35, mesh: m });
  }
  updateBolts(dt) {
    for (const bo of this.bolts) {
      bo.life -= dt;
      const { a, b } = bo;
      const p0 = new THREE.Vector3(a.x, a.y + 1.8, a.z + 1), p1 = new THREE.Vector3(b.x, b.y + 1.5, b.z);
      const pts = [];
      for (let i = 0; i <= 8; i++) {
        const p = p0.clone().lerp(p1, i / 8);
        if (i > 0 && i < 8) p.add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 0.8));
        pts.push(p);
      }
      // the bolt keeps one vertex buffer for its whole life and only rewrites its contents each frame
      // (making a new buffer every frame meant a GPU upload and allocation per frame per bolt)
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.12, 4, false);
      const g = bo.mesh.geometry;
      if (!g.attributes.position) { g.dispose(); bo.mesh.geometry = tube; }
      else {
        for (const n of ['position', 'normal']) { g.attributes[n].array.set(tube.attributes[n].array); g.attributes[n].needsUpdate = true; }
        tube.dispose();
      }
      bo.mesh.material.opacity = Math.min(1, bo.life * 5);
      if (bo.life <= 0) bo.mesh.visible = false;
    }
    this.bolts = this.bolts.filter((bo) => bo.life > 0);
  }

  // items near z, plus snowballs rolling toward the pack
  *candidates(z, pad) {
    for (const it of this.track.near(z, pad)) if (it.type !== 'roller') yield it;
    for (const it of this.track.allItems()) if (it.type === 'roller' && Math.abs(this.rollerZ(it) - z) < pad + 2) yield it;
  }
  collideItems(k) {
    const g = this.game;
    for (const it of this.candidates(k.z, 4)) {
      if (it.taken) continue;
      const iz = it.type === 'roller' ? this.rollerZ(it) : it.z;
      const dz = k.z - iz;
      const dx = Math.abs(k.x - it.x);
      const reach = 1.5 * k.scale;
      switch (it.type) {
        case 'spark':
          if (Math.abs(dz) < 1.8 && (dx < reach || (k.magnet > 0 && dx < LANE_W * 1.6)) && k.y < 2.8 + (it.h || 0)) {
            this.track.take(it); g.netEvent('take', it.id);
            this.onSpark(k, it);
            g.particles.emit(it.x, 1.2 + (it.h || 0), it.z, 0x66e8ff, 8, 4);
            sfx.coin();
          }
          break;
        case 'item':
          if (Math.abs(dz) < 1.7 && dx < reach && k.y < 3) { this.track.take(it); g.netEvent('take', it.id); g.giveItem(k); }
          break;
        case 'boost':
          if (dz > -0.5 && dz < 5 && dx < reach && k.y < 0.4) { if (k.boost < 0.3) sfx.boost(); k.boost = Math.max(k.boost, BOOST_TIME); }
          break;
        case 'ramp':
          if (dz > -2.2 && dz < 2.2 && dx < reach && k.grounded) { k.vy = RAMP_V; k.grounded = false; sfx.hop(); }
          break;
        case 'wall':
        case 'block':
          this.solid(k, it);
          break;
        case 'roller':
          if (Math.abs(dz) < 1.4 * k.scale + 1 && dx < reach && k.y < 2.2 && !it.hits.has(k)) {
            it.hits.add(k);
            if (k.mega > 0 || k.comet > 0) { this.track.take(it); g.netEvent('take', it.id); g.particles.emit(it.x, 1, iz, 0xffffff, 22, 9, 6); sfx.shock(); break; }
            if (k.dashT > 0) break;
            if (k.hit(1.1, 0.15)) { g.particles.emit(k.x, 1, k.z + 1, 0xffffff, 14, 6); this.onCrash(k); }
          }
          break;
        default: break;
      }
    }
  }

  // walls and crate towers are solid: you stop dead against them unless you jump a low wall,
  // Dash through, or are Mega/Comet (which smash them)
  solid(k, it) {
    const o = OBST[it.type];
    const s = k.scale;
    const halfW = LANE_W / 2 + KART_HALF_W * s - 0.35; // a little grace for side scrapes while changing lanes
    const px = halfW - Math.abs(k.x - it.x);
    const front = k.z + KART_FRONT * s, back = k.z - KART_BACK * s;
    const overlapZ = front > it.z - o.hd && back < it.z + o.hd;
    // close calls fill your energy: hop a wall, or skim past one at speed
    if (overlapZ && (k.y >= o.h - 0.05 ? px > 0 : px > -1.1 && px <= 0 && k.speed > 26)) this.closeCall(k, it, k.y >= o.h - 0.05);
    // a hop that gets the nose over a low wall clears it, even from a standstill (course.js hopClearsWall)
    if (it.type === 'wall' && overlapZ && px > 0 && hopClearsWall(k.y, front, it.z)) it.hits.add(k);
    if (k.y >= o.h - 0.05 || px <= 0 || !overlapZ) return;
    const g = this.game;
    if (k.mega > 0 || k.comet > 0) {
      this.track.take(it); g.netEvent('take', it.id);
      g.particles.emit(it.x, 1.2, it.z, 0xff8cf0, 26, 10, 7); sfx.shock();
      return;
    }
    // (a Dash that runs out halfway through a barrier finishes passing through it)
    if (k.phasing || it.hits.has(k)) { if (!it.hits.has(k)) { it.hits.add(k); g.particles.emit(it.x, 1.2, it.z, 0x66e8ff, 10, 5); } return; }
    const wasBefore = k.prevZ + KART_FRONT * s <= it.z - o.hd + 0.6;
    const pz = front - (it.z - o.hd);
    if ((wasBefore || pz < px) && px > 0.9) {
      // head-on: stop at the face
      const impact = k.speed;
      k.z = it.z - o.hd - KART_FRONT * s - 0.01;
      k.speed = Math.min(k.speed, 0);
      if (impact > 9) {
        k.speed = -Math.min(8, impact * 0.25);
        if (k.hit(it.type === 'block' ? 0.8 : 0.6, 0)) {
          g.particles.emit(k.x, 1.2, k.z + 2, 0xffffff, 16, 7, 5);
          this.onCrash(k);
        }
      }
    } else {
      // stuck inside with nowhere sideways to go (shoved in, or a lane change that can't be
      // undone): pop out through the nearest end instead of being pulled back in every frame
      if (k.prevLane === k.lane || Math.abs(laneX(k.prevLane) - it.x) < halfW) {
        if (k.z < it.z) { k.z = it.z - o.hd - KART_FRONT * s - 0.01; k.speed = Math.min(k.speed, 0); }
        else k.z = Math.max(k.z, it.z + o.hd + KART_BACK * s + 0.01);
        k.prevZ = k.z;
        return;
      }
      // side swipe while changing lanes: bounce back out
      const side = Math.sign(k.x - it.x) || 1;
      k.x = it.x + side * (halfW + 0.01);
      if (k.lane !== k.prevLane) { const l = k.lane; k.lane = k.prevLane; k.prevLane = l; }
      k.tilt = side * 1.5;
      sfx.bump();
    }
  }
  // after the round ends karts coast on with scoring stopped: barriers still stop them (no crash)
  finishCollide(k) {
    const s = k.scale;
    for (const it of this.track.near(k.z, 4)) {
      if (it.taken || (it.type !== 'wall' && it.type !== 'block')) continue;
      const o = OBST[it.type];
      if (k.y >= o.h - 0.05 || Math.abs(k.x - it.x) >= LANE_W / 2 + KART_HALF_W * s - 0.35) continue;
      if (k.z + KART_FRONT * s <= it.z - o.hd || k.z - KART_BACK * s >= it.z + o.hd) continue;
      // overlapping (driving, reversing or landing into it): out through the nearer face
      if (k.z < it.z) { k.z = it.z - o.hd - KART_FRONT * s - 0.01; k.speed = Math.min(k.speed, 0); }
      else { k.z = it.z + o.hd + KART_BACK * s + 0.01; k.speed = Math.max(k.speed, 0); }
    }
  }
  rollerZ(it) { return it.z - (it.v || 8) * this.time; }
  animRollers(dt) {
    for (const it of this.track.allItems()) if (it.type === 'roller' && it.mesh) { it.mesh.position.z = this.rollerZ(it); it.mesh.rotation.x -= dt * 6; }
  }

  onFall(k) {
    k.falling = true;
    sfx.fall();
    this.onCrash(k);
    setTimeout(() => {
      if (this.disposed) return;
      let z = k.z - 14;
      let lane = k.lane;
      for (let tries = 0; tries < 12; tries++) {
        const free = [2, 1, 3, 0, 4].find((l) => this.track.groundAt(laneX(l), z) && this.track.groundAt(laneX(l), z + 3));
        if (free !== undefined) { lane = free; break; }
        z -= 6;
      }
      const e = k.energy;
      k.place(lane, z);
      k.energy = e;
      k.ghost = 1.5;
    }, 900);
  }

  dispose() {
    this.disposed = true;
    this.game.scene.remove(this.root);
    // free this round's geometry, materials and textures (shared ones stay for the next round)
    const mats = new Set();
    this.root.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material) for (const m of [].concat(o.material)) if (!m.userData.shared) mats.add(m);
    });
    for (const m of [this.track.roadMat, this.track.sideMat, this.track.groundMat, this.track.curbStripMat, this.track.railMat, this.track.railGlowMat, this.track.dashMat, ...this.track.curbMats]) if (m) mats.add(m);
    for (const m of mats) { if (m.map && !m.map.userData.shared) m.map.dispose(); m.dispose(); }
    this.track.disposeGeos();
    for (const l of this.game.lightPool) l.intensity = 0;
  }

  // ---- CPU drivers
  itemCost(it, k) {
    switch (it.type) {
      case 'wall': return 6; case 'block': return 16; case 'roller': return 12; case 'gap': return 16;
      case 'spark': return k.energy < 90 ? -0.9 : 0; case 'item': return -2; case 'boost': return -1.5; case 'ramp': return -0.5;
      default: return 0;
    }
  }
  laneBias() { return 0; }
  botThrottle() { return { go: 1, back: 0 }; }
  botWantsZap(k) { return true; }
  botWantsDash() { return false; }
  botTactics() {}
  botControls(k, dt, skill) {
    const m = k.botMemo;
    const c = { ...this.botThrottle(k), left: false, right: false, jump: false, action: false };
    m.cd = (m.cd || 0) - dt;
    m.act = (m.act || 0) - dt;
    const look = 10 + Math.max(8, k.speed) * 1.1;
    const cost = [0, 0, 0, 0, 0].map((_, l) => Math.abs(l - k.lane) * 0.4 + this.laneBias(k, l));
    let jumpNow = false, blockAhead = false;
    const near = [99, 99, 99, 99, 99]; // distance to the closest solid thing or hole in each lane
    m.seen = m.seen || new Map();
    for (const it of this.candidates(k.z + look / 2, look / 2 + 2)) {
      if (it.taken) continue;
      const iz = it.type === 'roller' ? this.rollerZ(it) : it.z;
      const d = iz - k.z;
      if (d < -1 || d > look) continue;
      if (!m.seen.has(it.id)) m.seen.set(it.id, Math.random() < 0.7 + skill * 0.3);
      if (!m.seen.get(it.id)) continue;
      const w = this.itemCost(it, k) * (1.3 - d / look);
      cost[it.lane] += w;
      if (['block', 'roller', 'gap', 'wall'].includes(it.type)) near[it.lane] = Math.min(near[it.lane], Math.max(0, d));
      if (it.lane === k.lane) {
        // take off so we're at the top of the hop when we reach it
        const v = Math.max(8, k.speed);
        if ((it.type === 'wall' || it.type === 'gap') && d > v * 0.1 + 1 && d < v * 0.36 + 2.5) jumpNow = true;
        if ((it.type === 'block' || it.type === 'roller') && d > 0 && d < k.speed * 0.35 + 4) blockAhead = d;
      }
    }
    // getting to a lane means sliding through the ones in between: don't swipe into a tower
    for (let l = 0; l < LANES; l++) {
      if (l === k.lane) continue;
      const dir = Math.sign(l - k.lane);
      const swing = 5 + k.speed * 0.15 / (this.dashMul || 1);
      for (let j = k.lane + dir; j !== l + dir; j += dir) if (near[j] < swing) cost[l] += 18;
    }
    this.botTactics(k, c, skill, cost);
    if (m.cd <= 0) {
      let best = k.lane;
      for (let l = 0; l < LANES; l++) if (cost[l] < cost[best] - 0.5) best = l;
      if (best < k.lane) c.left = true;
      else if (best > k.lane) c.right = true;
      if (c.left || c.right) m.cd = 0.45 - skill * 0.3;
    }
    if (jumpNow && k.grounded) c.jump = true;
    // style points: flip if there's clearly time to land it (skilled drivers chance it more)
    if (!k.grounded && !k.falling && k.trick <= 0 && k.y > 0.6) {
      const land = (k.vy + Math.sqrt(Math.max(0, k.vy * k.vy + 60 * k.y))) / 30;
      if (land > 0.42 + 0.25 - skill * 0.12 && Math.random() < skill * 0.5) c.jump = true;
    }
    // a tower dead ahead, no way around and no energy to dash: hit the brakes
    if (blockAhead && blockAhead < k.speed * 0.22 + 3.5 && k.energy < DASH_COST && cost[k.lane] <= Math.min(...cost) + 0.5 && Math.random() < 0.3 + skill) { c.go = 0; c.back = 1; }
    // stuck against something: dash through it (or hop if out of energy)
    m.stuck = k.speed < 6 && k.stun <= 0 && !k.falling ? (m.stuck || 0) + dt : 0;
    if (m.stuck > 0.45) {
      if (k.energy >= DASH_COST) c.action = true; else if (k.grounded) c.jump = true;
      m.stuck = 0; m.act = 0.6;
    } else if (m.act <= 0) {
      // a tower coming up: dash through it
      if (blockAhead && !c.left && !c.right && k.energy >= DASH_COST && Math.random() < skill) { c.action = true; m.act = 1; }
      else if (k.energy >= ZAP_COST && this.botWantsZap(k) && this.zapTarget(k) && Math.random() < skill) { c.action = true; m.act = 1.2; }
      else if (this.botWantsDash(k, skill)) { c.action = true; m.act = 1; }
      else m.act = 0.25;
    }
    if (m.seen.size > 400) m.seen.clear();
    return c;
  }
  // ---- online sync
  netState() { return {}; }
  applyNet() {}
  clientUpdate(dt, t, karts) {
    if (karts.length) this.track.ensure(this.backZ(karts) - 40, Math.max(this.frontZ(karts) + 210, this.keepZ));
    this.track.animate(t, dt);
    this.animRollers(dt);
    this.updateBolts(dt);
  }
}

// ---------------------------------------------------------------- shared theme bits

// =====================================================================
// STAR CHASE: hold the star to score
// =====================================================================
function starShape() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.48 : 1.15;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.12, bevelSegments: 3 }).center();
}

export class StarMode extends Mode {
  static info = {
    fly: '⭐ Grab the star. Barriers block whole lanes',
    id: 'star', name: 'Star Chase', icon: '⭐',
    howto: 'Grab the glowing star and hold on! You score every second you carry it. Everyone else steals it by ramming you from behind, side-bashing you, or Zapping you. Crash into a barrier and the star flies away.',
    tip: 'The star is heavy: whoever holds it is a little slower. Points count double in the last 10 seconds!',
    theme: {
      sky: [0x2f8cff, 0xcfeaff], fog: 0xcfeaff, sun: 0xfff1d0, music: 262, hdri: 'park',
      road: '#4b4f68', roadSpeck1: '#5d6280', roadSpeck2: '#3d4057', ground: '#56c85f', groundDots: ['#4cbf55', '#62d16b', '#7fdc88', '#4cbf55', '#ffffff'],
      curb: [0xff3d6e, 0xffffff], rail: 0xf1f3f5, neon: 0xff3d6e, hills: 0x47b850,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 60;
    this.stars = [];
    for (let i = 0; i < this.starCount; i++) this.stars.push(this.makeStar(i));
    this.doubled = false;
  }
  get starCount() { return 1; }
  makeStar(i) {
    const g = new THREE.Group();
    const geo = starShape();
    const st = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffe066, emissive: 0xffb300, emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.2 }));
    st.castShadow = true;
    g.add(st);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.7, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.add(halo);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 60, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc94d, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.y = 30;
    // lights come from a fixed pool: adding or removing lights makes Safari recompile every shader
    const light = this.game.lightPool[i % this.game.lightPool.length];
    light.color.set(0xffc94d); light.intensity = 40; light.distance = 18; light.decay = 1.6;
    this.root.add(g);
    const wrap = new THREE.Group(); wrap.add(beam); this.root.add(wrap);
    // a glowing line across the road: the front of the race, nobody passes it
    const line = new THREE.Mesh(new THREE.PlaneGeometry(LANES * LANE_W + 1, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.2, 0.3), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    line.rotation.x = -Math.PI / 2; this.root.add(line);
    return { i, holder: null, state: 'loose', x: laneX(this.starCount > 1 ? (i ? 4 : 0) : 2), y: 1.6, z: 45 + i * 25, mesh: g, star: st, beam: wrap, line, fly: null, light };
  }
  holderStar(k) { return this.stars.find((s) => s.holder === k); }


  modeUpdate(dt, karts, t) {
    const n = karts.length;
    const last10 = !this.noDouble && this.timeLeft <= 10;
    if (last10 && !this.doubled) { this.doubled = true; this.game.center('DOUBLE STAR TIME!'); sfx.item(); }
    for (const k of karts) {
      if (this.holderStar(k)) { k.carryMul = n <= 2 ? 0.92 : 0.94; continue; }
      // slipstream: anyone who falls far behind the star gets pulled back into the hunt
      let gap = 1e9;
      for (const s of this.stars) gap = Math.min(gap, Math.max(0, s.z - k.z));
      k.carryMul = 1 + Math.min(0.55, Math.max(0, (gap - 10) / 45));
    }
    // 1v1: the chaser recharges faster so the hunt never stalls
    this.regenMul = n <= 2 ? 1.5 : 1;
    for (const s of this.stars) {
      if (s.state === 'held') {
        const k = s.holder;
        this.add(k, dt * (last10 ? 2 : 1));
        s.x = k.x; s.z = k.z; s.y = k.y + 4.6 * k.scale;
      } else if (s.state === 'fly') {
        const f = s.fly;
        f.t += dt;
        const u = Math.min(1, f.t / f.dur);
        s.x = f.x0 + (f.x1 - f.x0) * u; s.z = f.z0 + (f.z1 - f.z0) * u;
        s.y = 1.6 + Math.sin(u * Math.PI) * 7 + (1 - u) * (f.y0 - 1.6);
        if (u >= 1) s.state = 'loose';
      } else {
        // loose: anyone who touches it takes it
        s.y = 1.6 + Math.sin(t * 3 + s.i) * 0.25;
        s.looseT = (s.looseT || 0) + dt;
        // a loose star runs away down the road (slower than a kart, so you can catch it)
        s.z += Math.min(20, s.looseT * 12) * dt;
        let grabber = null, bd = 1e9;
        for (const k of karts) {
          if (k.out || k.falling || k.noGrab || this.holderStar(k)) continue;
          const d = Math.abs(k.z - s.z);
          if (d < 2.6 && Math.abs(k.x - s.x) < 2.2 && k.y < 4 && d < bd) { bd = d; grabber = k; }
        }
        if (grabber) this.give(s, grabber, null);
      }
    }
    this.holdTheLine(karts);
    this.syncStars(t, dt);
    if (Math.random() < dt * 20) for (const s of this.stars) this.game.particles.emitFx(s.x + (Math.random() - 0.5) * 1.5, s.y, s.z, 0xffd43b, 1, 1.5, 1.5);
  }

  // Nobody gets ahead of the star: the holder (or the loose star) is always the front of the pack.
  leadLine() {
    let lead = -1e9;
    for (const s of this.stars) lead = Math.max(lead, s.state === 'held' ? s.holder.z - 1.6 : s.z + 0.8);
    return lead;
  }
  leadSpeed() {
    let v = 0;
    for (const s of this.stars) v = Math.max(v, s.state === 'held' ? s.holder.speed : 20);
    return v;
  }
  holdTheLine(karts) {
    const lead = this.leadLine(), v = this.leadSpeed();
    for (const k of karts) {
      if (k.out || this.holderStar(k) || k.z <= lead) continue;
      k.z = lead;
      k.speed = Math.min(k.speed, v + 2);
    }
    for (const s of this.stars) {
      s.line.position.set(0, 0.05, s.state === 'held' ? s.holder.z - 1.6 : s.z + 0.8);
      s.line.visible = s.state !== 'fly';
    }
  }

  give(s, k, from) {
    s.holder = k; s.state = 'held'; s.fly = null; s.looseT = 0;
    k.immune = 1.5;
    if (from) { from.speed *= 0.7; }
    this.game.toast(from ? `${k.name} stole the star from ${from.name}!` : `${k.name} grabbed the star!`, k.css);
    this.game.particles.emit(k.x, 3, k.z, 0xffd43b, 24, 7, 6);
    sfx.item();
    this.game.onStarGrab && this.game.onStarGrab(k, from);
  }

  // throw the star out ahead of where it was
  toss(s, x, z, y, toZ) {
    s.holder = null; s.state = 'fly'; s.looseT = 0;
    let lane = Math.floor(Math.random() * LANES);
    let z1 = toZ;
    for (let i = 0; i < 12 && !this.track.groundAt(laneX(lane), z1); i++) z1 += 5;
    s.fly = { t: 0, dur: 0.9, x0: x, z0: z, y0: y, x1: laneX(lane), z1 };
  }

  onCrash(k) {
    const s = this.holderStar(k);
    if (!s) return;
    this.toss(s, k.x, k.z, s.y, k.z + 12 + Math.random() * 6);
    this.game.toast(`${k.name} dropped the star!`, '#ffd43b');
    sfx.bad();
  }

  onBump(back, front, rel, attacker) {
    if (!attacker) return;
    const victim = attacker === back ? front : back;
    const s = this.holderStar(victim);
    if (!s || victim.immune > 0 || this.holderStar(attacker)) return;
    if (victim.shield > 0) { victim.shield = 0; victim.ghost = 0.5; sfx.bump(); return; }
    this.give(s, attacker, victim);
  }

  zapTarget(k) {
    if (this.holderStar(k)) return super.zapTarget(k);
    let best = null;
    for (const s of this.stars) {
      const o = s.holder;
      if (!o || o === k || o.immune > 0) continue;
      const dz = o.z - k.z;
      const range = (this.game.karts.length <= 2 ? 22 : 16) * (k.stats ? k.stats.zap : 1);
      if (dz < -5 || dz > range || Math.abs(o.lane - k.lane) > 1) continue;
      best = o;
    }
    return best;
  }
  onZap(k, t) {
    const s = this.holderStar(t);
    if (!s || this.holderStar(k)) { super.onZap(k, t); return; }
    if (t.hit(0.6, 0.6)) this.give(s, k, t);
  }

  syncStars(t, dt) {
    for (const s of this.stars) {
      s.mesh.position.set(s.x, s.y, s.z);
      s.light.position.set(s.x, s.y + 0.5, s.z);
      s.star.rotation.y += dt * (s.state === 'held' ? 3 : 1.6);
      s.mesh.scale.setScalar(s.state === 'held' ? 0.85 : 1.15 + Math.sin(t * 5) * 0.06);
      s.beam.position.set(s.x, 0, s.z);
      s.beam.visible = !!this.constructor.info.theme.night;
    }
  }

  standing(k) { return this.score(k); }
  hudText(k) {
    const pts = Math.floor(this.score(k));
    if (this.holderStar(k)) return `⭐ ${pts} · HOLDING!`;
    let near = null;
    for (const s of this.stars) if (!near || Math.abs(s.z - k.z) < Math.abs(near.z - k.z)) near = s;
    if (!near) return `⭐ ${pts}`;
    const d = Math.round(near.z - k.z);
    return `⭐ ${pts} · star ${Math.abs(d)}m ${d >= 0 ? '▲' : '▼'}`;
  }

  // CPU drivers chase the star, and the holder steers away from chasers
  laneBias(k, l) {
    const mine = this.holderStar(k);
    if (mine) {
      let b = 0;
      for (const o of this.game.karts) {
        if (o === k || o.out || o.z > k.z || k.z - o.z > 16) continue;
        const close = k.z - o.z < 8 ? 2 : 1;
        if (o.lane === l) b += 3 * close;
        else if (Math.abs(o.lane - l) === 1) b += 0.8 * close;
      }
      return b;
    }
    let tgt = null, bd = 1e9;
    for (const s of this.stars) { const d = Math.abs(s.z - k.z); if (d < bd) { bd = d; tgt = s; } }
    if (!tgt || tgt.z - k.z > 60 || tgt.z < k.z - 3) return 0;
    const tl = Math.round((LANES - 1) / 2 - tgt.x / LANE_W);
    return l === tl ? -5 : Math.abs(l - tl) === 1 ? -1.5 : 0;
  }
  botWantsZap(k) { return !this.holderStar(k); }
  holderNear(k) {
    let best = null, bd = 1e9;
    for (const s of this.stars) if (s.holder && s.holder !== k) { const d = Math.abs(s.holder.z - k.z); if (d < bd) { bd = d; best = s.holder; } }
    return best;
  }
  botWantsDash(k, skill) {
    if (k.energy < DASH_COST || Math.random() > skill) return false;
    if (this.holderStar(k)) {
      // holder: burst away when a hunter is right on my tail or lining up a Zap
      return this.game.karts.some((o) => o !== k && !o.out && o.z < k.z && k.z - o.z < (o.energy >= ZAP_COST ? 14 : 6) && Math.abs(o.lane - k.lane) <= 1);
    }
    // hunter: dash-ram the holder when lined up behind them
    const h = this.holderNear(k);
    return !!h && h.lane === k.lane && h.immune <= 0 && h.z - k.z > 3 && h.z - k.z < 12 && k.energy < ZAP_COST;
  }
  botTactics(k, c, skill, cost) {
    if (this.holderStar(k)) return;
    const h = this.holderNear(k);
    // side-bash: the holder is right beside me, swerve into them
    if (h && h.immune <= 0 && Math.abs(h.lane - k.lane) === 1 && Math.abs(h.z - k.z) < 3.5 && !k.laneDashing && Math.random() < skill * 0.5) {
      if (h.lane < k.lane) c.left = true; else c.right = true;
      k.botMemo.cd = 0.5;
    }
  }
  botThrottle(k) {
    if (this.holderStar(k)) return { go: 1, back: 0 };
    return { go: 1, back: 0 };
  }

  netState() { return { s: this.stars.map((s) => [s.holder ? s.holder.idx : -1, s.state === 'held' ? 0 : s.state === 'fly' ? 1 : 2, +s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2)]) }; }
  applyNet(d) {
    d.s.forEach((a, i) => {
      const s = this.stars[i];
      if (!s) return;
      s.holder = this.game.karts.find((k) => k.idx === a[0]) || null;
      s.state = ['held', 'fly', 'loose'][a[1]];
      s.tx = a[2]; s.ty = a[3]; s.tz = a[4];
    });
  }
  clientUpdate(dt, t, karts) {
    super.clientUpdate(dt, t, karts);
    for (const s of this.stars) {
      if (s.state === 'held' && s.holder) { s.x = s.holder.x; s.z = s.holder.z; s.y = s.holder.y + 4.6 * s.holder.scale; }
      else if (s.tz !== undefined) { const a = 1 - Math.exp(-15 * dt); s.x += (s.tx - s.x) * a; s.y += (s.ty - s.y) * a; s.z += (s.tz - s.z) * a; }
    }
    this.syncStars(t, dt);
  }
}

// ---- Frosty Star: icy road, dashing between lanes is slow, snowballs roll at you
export class FrostStarMode extends StarMode {
  static info = {
    fly: '❄️ Ice, and giant snowballs rolling at you',
    id: 'frost', name: 'Frosty Star', icon: '❄️',
    howto: 'Star Chase on ice! Changing lanes is slow and slidey, and giant snowballs roll straight at you. Hold the star to score.',
    tip: 'Plan your lane changes early. Dash (Action) blasts you straight through a snowball.',
    theme: {
      sky: [0x1d3b7a, 0x9fb7ff], fog: 0x9fb2e6, sun: 0xd0ebff, music: 220, night: false, hdri: 'dawn',
      road: '#7d9fd0', roadSpeck1: '#9bb8e2', roadSpeck2: '#6a8cc0', roadRough: 0.2, roadGloss: 0.5, ground: '#c9d9f2', groundDots: ['#d8e4f7', '#b8cbea', '#aabfe3'], sunI: 1.4, bloom: 0.08,
      curb: [0x3d9bff, 0xffffff], rail: 0xdbe9ff, neon: 0x4dabf7, hills: 0xf1f6ff,
    },
  };
  constructor(game, seed) { super(game, seed); this.dashMul = COURSES.frost.laneMul; this.keepZ = 380; }
  // start on the first snowball (they begin far up the road and roll toward the start line)
  flyFocus() {
    let z = 1e9;
    for (const it of this.track.allItems()) if (it.type === 'roller') z = Math.min(z, this.rollerZ(it));
    return z <= this.keepZ - 10 ? z : super.flyFocus();
  }
}

// ---- Sky Star: a road in the sky with holes. Fall with the star and it's up for grabs.
export class SkyStarMode extends StarMode {
  static info = {
    fly: '☁️ Holes in the road: hop them',
    id: 'skystar', name: 'Sky Star', icon: '☁️',
    howto: 'Star Chase on a road in the clouds, full of holes! Hop the gaps or dash around them. Fall off while holding the star and you lose it.',
    tip: 'Going faster means longer jumps. Bump the holder toward a gap!',
    theme: {
      sky: [0x4dabf7, 0xfff3bf], fog: 0xe3ecff, sun: 0xffffff, music: 196, hdri: 'sunset',
      road: '#8f7bff', roadSpeck1: '#a597ff', roadSpeck2: '#7c66f0', ground: null, groundDots: [], roadDepth: 1.2, noRails: true,
      curb: [0xff7ac3, 0xffd43b, 0x74c0fc], neon: 0xff7ac3,
    },
  };
}

// ---- Neon Night: two stars at once on a glowing night track
export class NeonStarMode extends StarMode {
  static info = {
    fly: '🌃 Two stars tonight',
    id: 'neon', name: 'Neon Night', icon: '🌃',
    howto: 'Two stars at once on a glowing night track! Hold either one to score. You can only carry one at a time.',
    tip: 'Zap reaches farther than you think. Watch for the light beams to find the stars.',
    theme: {
      sky: [0x0b0626, 0x3a1466], fog: 0x1a0b3a, sun: 0xb9a6ff, music: 330, night: true, hdri: 'night',
      road: '#1d1b33', roadSpeck1: '#2b2850', roadSpeck2: '#15132a', roadRough: 0.25, roadGloss: 1, ground: '#120c2a', groundDots: ['#2a1f5a', '#ff3dd0', '#22d3ff', '#1b1240'],
      curb: [0xff3dd0, 0x22d3ff], rail: 0x2b2850, neon: 0x22d3ff, hills: 0x1b1240,
    },
  };
  get starCount() { return 2; }
}

// ---- Star Royale: the lowest scorer is knocked out every few seconds. Last kart standing wins.
export class RoyaleStarMode extends StarMode {
  static info = {
    fly: '👑 Lowest score gets knocked out',
    id: 'royale', name: 'Star Royale', icon: '👑', minKarts: 3,
    howto: 'Star Chase with knockouts! Every few seconds whoever has the fewest star points is OUT. Keep scoring to survive. Last kart driving wins the round.',
    tip: 'Watch the knockout timer. If you\'re at the bottom, you need the star NOW.',
    theme: {
      sky: [0xff7b54, 0xffe8a3], fog: 0xffd8a8, sun: 0xffc078, music: 247, hdri: 'sunset', sunI: 2.2,
      road: '#4a4458', roadSpeck1: '#5a5468', roadSpeck2: '#3a3446', ground: '#8ccf5a', groundDots: ['#7dc24c', '#9bd96a', '#b5e48c'],
      curb: [0xffa94d, 0xffffff], rail: 0xf1f3f5, neon: 0xffa94d, hills: 0x82c45a,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    const n = game.karts.length;
    this.every = n > 6 ? 9 : 12;
    this.duration = 14 + this.every * Math.max(1, n - 1) + 2;
    this.nextKO = 14;
    this.noDouble = true;
    this.elim = new Map();
  }
  get timeLeft() { return Math.max(0, this.nextKO - this.time); }
  modeUpdate(dt, karts, t) {
    super.modeUpdate(dt, karts.filter((k) => !k.out), t);
    if (this.time < this.nextKO) return;
    const alive = karts.filter((k) => !k.out);
    if (alive.length <= 1) return;
    this.nextKO += this.every;
    // lowest score goes; ties go to whoever is furthest back
    alive.sort((a, b) => this.score(a) - this.score(b) || a.z - b.z);
    const k = alive[0];
    const s = this.holderStar(k);
    if (s) this.toss(s, k.x, k.z, s.y, k.z + 10);
    k.out = true; this.elim.set(k, this.time);
    sfx.fall();
    this.game.particles.emit(k.x, 1.5, k.z, 0xffd43b, 30, 8, 8);
    this.game.toast(`👑 ${k.name} is knocked out!`, k.css);
    if (alive.length === 3) this.game.center('FINAL TWO!');
  }
  isOver() { return this.game.karts.filter((k) => !k.out).length <= 1; }
  standing(k) { return k.out ? (this.elim.get(k) || 0) : 1e5 + this.score(k); }
  hudText(k) {
    if (k.out) return '👑 OUT';
    return super.hudText(k);
  }
  netState() { return { ...super.netState(), ko: +this.nextKO.toFixed(2) }; }
  applyNet(st) { super.applyNet(st); this.nextKO = st.ko; }
}

// =====================================================================
// LAVA: Lava Escape
// =====================================================================
export class LavaMode extends Mode {
  static info = {
    fly: '🌋 The lava wall is right behind you',
    id: 'lava', name: 'Lava Escape', icon: '🌋',
    howto: 'A wall of lava is chasing you and it keeps speeding up! Get caught and you\'re out. Last kart driving wins.',
    tip: 'Save energy: a Dash blasts you through barriers when you\'re boxed in. Zap the kart ahead to slow them down.',
    theme: {
      sky: [0x4a1010, 0xff8c5a], fog: 0x6b2418, sun: 0xffc9a8, music: 175, hdri: 'sunset',
      road: '#2e2a33', roadSpeck1: '#3f3945', roadSpeck2: '#221f27', ground: '#231a1a', groundDots: ['#3b2f2f', '#2e2424', '#4a3434', '#ff6b00'],
      curb: [0xffa94d, 0x343a40], rail: 0x3b3540, neon: 0xff6b00, night: true, hills: 0x2b1d1d,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 100;
    this.lavaZ = -60;
    this.elim = new Map();
    const lava = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(60, 9, 4), new THREE.MeshStandardMaterial({ color: 0xff5a00, emissive: 0xff3300, emissiveIntensity: 2, roughness: 0.4 }));
    wall.position.y = 3; lava.add(wall);
    for (let i = 0; i < 14; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(at(Math.random, 1.2, 2.6), 14, 10), new THREE.MeshStandardMaterial({ color: 0xffa94d, emissive: 0xff6b00, emissiveIntensity: 1.8 }));
      b.position.set(-25 + i * 3.8, 7 + Math.random() * 2, 1); lava.add(b);
    }
    const glow = game.lightPool[0];
    glow.color.set(0xff6b00); glow.intensity = 300; glow.distance = 40; glow.decay = 2;
    this.glow = glow;
    this.lava = lava; this.root.add(lava);
    lava.position.z = this.lavaZ; glow.position.set(0, 4, this.lavaZ + 4); // in place before the round starts, for the flyover
  }
  flyFocus() { return this.lavaZ; }
  lavaSpeed() { return Math.min(37, 12 + this.time * 0.45); }
  modeUpdate(dt, karts, t) {
    this.lavaZ += this.lavaSpeed() * dt;
    // the lava is never far behind the last kart, so there's always pressure
    this.lavaZ = Math.max(this.lavaZ, this.backZ(karts) - 55);
    this.lava.position.set(0, 0, this.lavaZ);
    this.glow.position.set(0, 4, this.lavaZ + 4);
    this.lava.children.forEach((b, i) => { if (i > 0 && b.isMesh) b.position.y = 7 + Math.sin(t * 3 + i) * 1.2; });
    for (const k of karts) {
      if (k.out) continue;
      if (k.z < this.lavaZ + 2) {
        k.out = true; this.elim.set(k, this.time);
        sfx.fall();
        this.game.particles.emit(k.x, 1, k.z, 0xff6b00, 30, 8, 8);
        this.game.toast(`${k.name} got toasted! 🔥`, k.css);
      }
    }
  }
  standing(k) { return k.out ? this.elim.get(k) || 0 : 1e5 + k.z; }
  isOver() { const alive = this.game.karts.filter((k) => !k.out).length; return alive <= (this.game.karts.length > 1 ? 1 : 0) || this.time >= this.duration; }
  hudText(k) { return k.out ? '🔥 OUT' : `${Math.max(0, Math.floor(k.z - this.lavaZ))}m ahead`; }
  netState() { return { lz: +this.lavaZ.toFixed(2) }; }
  applyNet(s) { this.lavaZ = s.lz; }
  clientUpdate(dt, t, karts) { super.clientUpdate(dt, t, karts); this.lava.position.set(0, 0, this.lavaZ); this.glow.position.set(0, 4, this.lavaZ + 4); }
}

// =====================================================================
// BOMB: Hot Potato
// =====================================================================
export class BombMode extends Mode {
  static info = {
    fly: '💣 Dodge the barriers while you pass the bomb',
    id: 'bomb', name: 'Hot Potato', icon: '💣',
    howto: 'One kart carries a bomb. Bump into anyone, or Zap them, to pass it on before it blows! Whoever gets blown up the fewest times wins.',
    tip: 'Carrying the bomb makes you faster. Hit the brakes to let someone run into you!',
    theme: {
      sky: [0xf06595, 0xfff0f6], fog: 0xffdeeb, sun: 0xffffff, music: 294, hdri: 'park',
      road: '#9775fa', roadSpeck1: '#a98bff', roadSpeck2: '#845ef7', ground: '#ffc9de', groundDots: ['#ffffff', '#d0bfff', '#a5d8ff', '#ffe066'],
      curb: [0xff3d6e, 0xffffff], rail: 0xffffff, neon: 0xff3d6e, hills: 0xffb3d1,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 60;
    this.holder = null; this.fuse = 0; this.wait = 2; this.passCd = 0;
    this.booms = new Map();
    const bomb = new THREE.Group();
    bomb.add(mesh(new THREE.SphereGeometry(0.75, 24, 18), 0x212529, { opts: { roughness: 0.2, metalness: 0.4 } }));
    const fuse = mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 6), 0xc9a26a); fuse.position.y = 0.85; bomb.add(fuse);
    this.spark = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2, 0.5) }));
    this.spark.position.y = 1.15; bomb.add(this.spark);
    bomb.visible = false;
    this.bomb = bomb; this.root.add(bomb);
  }
  modeUpdate(dt, karts, t) {
    this.passCd = Math.max(0, this.passCd - dt);
    if (!this.holder) {
      this.wait -= dt;
      if (this.wait <= 0 && this.time < this.duration - 4) {
        const pool = karts.filter((k) => k !== this.lastBoom);
        this.holder = pool[Math.floor(Math.random() * pool.length)];
        this.fuse = 9 + Math.random() * 4;
        this.game.toast(`${this.holder.name} has the bomb! 💣`, this.holder.css);
        sfx.item();
      }
    } else {
      this.fuse -= dt;
      if (this.fuse <= 0) {
        const k = this.holder;
        this.booms.set(k, (this.booms.get(k) || 0) + 1);
        k.stun = Math.max(k.stun, 1.4); k.speed *= 0.2; k.vy = 9; k.grounded = false;
        this.game.particles.emit(k.x, 2, k.z, 0xff922b, 40, 12, 9);
        sfx.shock();
        this.game.toast(`💥 BOOM! ${k.name} got blown up!`, k.css);
        this.lastBoom = k; this.holder = null; this.wait = 2.5;
      }
    }
    for (const k of karts) k.carryMul = k === this.holder ? 1.12 : 1;
    this.syncBomb(t);
  }
  syncBomb(t) {
    const h = this.holder;
    this.bomb.visible = !!h;
    if (h) {
      this.bomb.position.set(h.x, h.y + 4.3 * h.scale, h.z);
      const pulse = 1 + Math.sin(t * (this.fuse < 3 ? 30 : 10)) * 0.08;
      this.bomb.scale.setScalar(pulse);
      this.spark.visible = Math.floor(t * 12) % 2 === 0;
    }
  }
  pass(to) {
    this.holder = to; this.passCd = 1;
    this.game.toast(`${to.name} has the bomb!`, to.css);
    sfx.bump();
  }
  onBump(back, front) {
    if (!this.holder || this.passCd > 0) return;
    const other = this.holder === back ? front : this.holder === front ? back : null;
    if (other) this.pass(other);
  }
  zapTarget(k) {
    if (k !== this.holder || this.passCd > 0) return null;
    return this.nearest(k, 18);
  }
  onZap(k, t) { if (k === this.holder) this.pass(t); }
  botWantsZap(k) { return k === this.holder; }
  standing(k) { return -(this.booms.get(k) || 0) * 1e5 + k.z * 0.01; }
  hudText(k) { return k === this.holder ? `💣 ${Math.ceil(this.fuse)}s!` : `💥 ×${this.booms.get(k) || 0}`; }
  laneBias(k, l) {
    if (!this.holder) return 0;
    if (k === this.holder) {
      const tgt = this.nearest(k);
      return tgt && Math.abs(tgt.z - k.z) < 30 ? (l === tgt.lane ? -4 : 0) : 0;
    }
    return Math.abs(this.holder.z - k.z) < 14 && l === this.holder.lane ? 5 : 0;
  }
  nearest(k, maxD = 1e9) {
    let best = null, bd = maxD;
    for (const o of this.game.karts) if (o !== k && !o.out) { const d = Math.abs(o.z - k.z); if (d < bd) { bd = d; best = o; } }
    return best;
  }
  botThrottle(k) {
    if (k === this.holder) {
      const tgt = this.nearest(k);
      if (tgt && tgt.z < k.z - 2) return { go: 0, back: 1 };
    }
    return { go: 1, back: 0 };
  }
  netState() { return { h: this.holder ? this.holder.idx : -1, f: +this.fuse.toFixed(2) }; }
  applyNet(s) { this.holder = this.game.karts.find((k) => k.idx === s.h) || null; this.fuse = s.f; }
  clientUpdate(dt, t, karts) { super.clientUpdate(dt, t, karts); this.syncBomb(t); }
}


// ---------------------------------------------------------------- Team Star (2 teams, 4+ karts)
// Star Chase in two teams: every second a teammate holds the star scores for the whole team.
// Teammates can't steal from each other, so the others run interference. Two human players are
// always put on the same team (a couch co-op round); the CPU karts fill both teams evenly.
const TEAM_COLORS = [0x3d9bff, 0xff8a1f], TEAM_ICONS = ['🔵', '🟠'], TEAM_NAMES = ['Blue', 'Orange'];
export class TeamStarMode extends StarMode {
  static info = {
    fly: '🤝 Two teams, one star',
    id: 'team', name: 'Team Star', icon: '🤝', minKarts: 4,
    howto: 'Two teams, one star. Every second anyone on your team holds the star scores for the whole team. You can\'t steal from a teammate: block for them, bash the other team, and Zap their holder.',
    tip: 'Blue and orange markers show the teams. When a teammate has the star, ride beside them and bump hunters away.',
    theme: {
      sky: [0x22b8cf, 0xd3f9f8], fog: 0xd3f9f8, sun: 0xfff4e0, music: 330, hdri: 'park',
      road: '#454c66', roadSpeck1: '#565e7c', roadSpeck2: '#383e54', ground: '#5cc98a', groundDots: ['#4fbe7f', '#6fd69a', '#8ee3b0', '#ffffff'],
      curb: [0x3d9bff, 0xff8a1f], rail: 0xf1f3f5, neon: 0x22b8cf, hills: 0x45b97a,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.noDouble = false;
    this.team = new Map();
    const ks = game.karts, humans = ks.filter((k) => !k.isBot && !k.remote).concat(ks.filter((k) => k.remote));
    const half = Math.ceil(ks.length / 2);
    const a = [], b = [];
    // two people together, otherwise people alternate; CPUs fill up so both sides are even
    if (humans.length === 2 && ks.length >= 4) a.push(...humans); else humans.forEach((k, i) => (i % 2 ? b : a).push(k));
    for (const k of ks) if (!a.includes(k) && !b.includes(k)) (a.length < half && a.length <= b.length ? a : b).push(k);
    a.forEach((k) => this.team.set(k, 0)); b.forEach((k) => this.team.set(k, 1));
    // an odd number of karts leaves one team a kart short: it scores faster to make up for it
    this.teamMul = [a, b].map((t) => Math.pow(Math.max(a.length, b.length) / Math.max(1, t.length), 0.8));
    this.tint();
  }
  tint() {
    for (const k of this.game.karts) {
      if (!k.marker) continue;
      if (k.marker.userData.c0 === undefined) k.marker.userData.c0 = k.marker.material.color.getHex();
      k.marker.material.color.setHex(TEAM_COLORS[this.team.get(k) || 0]);
      k.teamMark = true;
    }
  }
  add(k, n) { super.add(k, n * (this.teamMul ? this.teamMul[this.team.get(k) || 0] : 1)); }
  mates(k, o) { return o && k !== o && this.team.get(k) === this.team.get(o); }
  teamScore(t) { let n = 0; for (const [k, tt] of this.team) if (tt === t) n += this.score(k); return n; }
  standing(k) { return this.teamScore(this.team.get(k) || 0); }
  hudText(k) {
    const t = this.team.get(k) || 0;
    const me = Math.floor(this.teamScore(t)), them = Math.floor(this.teamScore(1 - t));
    const held = this.stars.find((s) => s.holder);
    const who = held ? (held.holder === k ? 'HOLDING!' : this.mates(k, held.holder) ? 'team has it' : 'GET IT BACK') : 'grab it';
    return `${TEAM_ICONS[t]} ${me}–${them} · ${who}`;
  }
  onBump(back, front, rel, attacker) { if (this.mates(back, front)) return; super.onBump(back, front, rel, attacker); }
  onZap(k, t) { if (this.mates(k, t)) return; super.onZap(k, t); }
  zapTarget(k) {
    const t = super.zapTarget(k);
    return t && this.mates(k, t) ? null : t;
  }
  holderNear(k) {
    let best = null, bd = 1e9;
    for (const s of this.stars) if (s.holder && s.holder !== k && !this.mates(k, s.holder)) { const d = Math.abs(s.holder.z - k.z); if (d < bd) { bd = d; best = s.holder; } }
    return best;
  }
  teammateHolds(k) { return this.stars.some((s) => this.mates(k, s.holder)); }
  laneBias(k, l) {
    if (!this.teammateHolds(k)) return super.laneBias(k, l);
    // escort: stay a lane beside the holder, between them and anyone chasing
    const h = this.stars.find((s) => this.mates(k, s.holder)).holder;
    return Math.abs(l - h.lane) === 1 ? -2 : l === h.lane ? 1.5 : 0;
  }
  botWantsZap(k) { return !this.holderStar(k); }
  netState() { return { ...super.netState(), tm: this.game.karts.map((k) => this.team.get(k) || 0) }; }
  applyNet(s) {
    super.applyNet(s);
    if (s.tm) { let changed = false; this.game.karts.forEach((k, i) => { if (this.team.get(k) !== s.tm[i]) { this.team.set(k, s.tm[i]); changed = true; } }); if (changed) this.tint(); }
  }
  dispose() {
    for (const k of this.game.karts) { k.teamMark = false; if (k.marker && k.marker.userData.c0 !== undefined) { k.marker.material.color.setHex(k.marker.userData.c0); delete k.marker.userData.c0; } }
    super.dispose();
  }
}

// ---------------------------------------------------------------- practice
// A guided solo round: one step at a time (drive, lanes, jump, trick, dash, grab, hold, steal back).
// No clock and no score. The CPUs only start fighting for the star at the last step.
// =====================================================================
// RACES: first across the finish line. The main way to play.
// =====================================================================
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
export class RaceMode extends Mode {
  static info = {
    fly: '🏁 Race to the finish. Barriers block whole lanes',
    id: 'race', name: 'Grand Prix', icon: '🏁',
    howto: 'First across the finish line wins! Weave between the barriers, hop the low striped walls, and Dash (Action) straight through anything in your way. Hit a barrier and you lose all your speed.',
    tip: 'There is always an open lane right next to you. Blue sparks fill your energy: Zap the kart ahead to slow it down.',
    theme: StarMode.info.theme,
  };
  // on the prototype, not set in the constructor: the track is built by the parent constructor and needs it
  get finishZ() { return this.game.attract ? 1e9 : (this.game.raceLen || 1900); } // the menu's background race never ends
  constructor(game, seed) {
    super(game, seed);
    this.duration = 150; // nobody is left waiting for ever
    this.done = []; // karts in finishing order
    this.endAt = null;
  }
  // nothing on the road at the line or after it (snowballs that start beyond it still roll back down the course)
  gen(r, ci, z0) { return super.gen(r, ci, z0).filter((it) => (it.type === 'roller' ? z0 < this.finishZ - 20 : it.z < this.finishZ - 14)); }
  get timeLeft() { return this.endAt === null ? null : Math.max(0, this.endAt - this.time); }
  isOver() { return this.time >= this.duration || (this.endAt !== null && this.time >= this.endAt) || this.game.karts.every((k) => k.out || k.finished); }
  standing(k) { return k.finished ? 1e6 - this.done.indexOf(k) : k.z; }
  place(k) { return [...this.game.karts].sort((a, b) => this.standing(b) - this.standing(a)).indexOf(k); }
  hudText(k) { return k.finished ? `🏁 ${ORD[this.done.indexOf(k)]}` : `${ORD[this.place(k)]} · ${Math.max(0, Math.ceil(this.finishZ - k.z))}m to go`; }
  modeUpdate(dt, karts) {
    for (const k of karts) {
      if (this.done.includes(k)) { k.finished = true; continue; } // (a respawn clears the flag: once over the line, always over it)
      if (k.out || k.z < this.finishZ) continue;
      k.finished = true; this.done.push(k);
      const g = this.game, n = this.done.length;
      g.particles.emit(k.x, 2, k.z, k.color, 26, 9, 6);
      if (n === 1) sfx.win(); else sfx.item();
      if (!k.isBot) g.popText && g.popText(k, n === 1 ? 'WINNER! 🏁' : `${ORD[n - 1].toUpperCase()}! 🏁`);
      // once someone wins, everyone else gets a short while to come in
      if (this.endAt === null) { this.endAt = this.time + 15; g.toast(`🏁 ${k.name} wins the race! 15 seconds to finish`, k.css); }
    }
  }
  // a kart that has finished rolls to a stop past the line
  botThrottle(k) { return k.finished ? { go: 0, back: 1 } : { go: 1, back: 0 }; }
  // CPUs spend a full energy bar on a Dash down a clear lane
  botWantsDash(k) { return !k.finished && k.energy >= 96 && Math.random() < 0.3; }
  netState() { return { f: this.done.map((k) => k.idx) }; }
  applyNet(s) { if (s && s.f) for (const k of this.game.karts) k.finished = s.f.includes(k.idx); }
}
export class FrostRaceMode extends RaceMode {
  static info = {
    fly: '❄️ Ice, and giant snowballs rolling at you',
    id: 'frostrace', name: 'Snowball Run', icon: '❄️',
    howto: 'A race on ice! Changing lanes is slow and slidey, and giant snowballs roll straight at you. First across the finish line wins.',
    tip: 'Plan your lane changes early. Dash (Action) blasts you straight through a snowball.',
    theme: FrostStarMode.info.theme,
  };
  constructor(game, seed) { super(game, seed); this.dashMul = COURSES.frostrace.laneMul; this.keepZ = 380; }
  flyFocus() { return FrostStarMode.prototype.flyFocus.call(this); }
}
export class SkyRaceMode extends RaceMode {
  static info = {
    fly: '☁️ Holes in the road: steer round them or hop',
    id: 'skyrace', name: 'Cloud Dash', icon: '☁️',
    howto: 'A race on a road in the clouds, full of holes! Steer round the gaps or hop them. Fall and you drop back a little. First across the finish line wins.',
    tip: 'Going faster means longer jumps. There is always solid road in the lane next to you.',
    theme: SkyStarMode.info.theme,
  };
}
export class NeonRaceMode extends RaceMode {
  static info = {
    fly: '🌃 Night sprint: boost pads and ramps everywhere',
    id: 'neonrace', name: 'Neon Sprint', icon: '🌃',
    howto: 'A night race packed with boost pads and ramps. Hit the glowing arrows to fly, but watch what you land in front of. First across the finish line wins.',
    tip: 'A ramp throws you right over the next row of barriers. Flip in the air (jump again) for an extra boost when you land.',
    theme: NeonStarMode.info.theme,
  };
}

// The tutorial: a short guided race. main.js runs the lesson cards (shared/tutor.js) and tells this
// mode which lesson is on; this mode puts that lesson's road in front of the player (course.js
// lessonChunk) and says when the player has done the move (this.passed).
export const PRACTICE_STEPS = LESSONS;
const TUT_FINISH = 330; // metres of real racing in the last lesson
export class PracticeMode extends RaceMode {
  static info = {
    ...RaceMode.info, id: 'practice', name: 'Tutorial', icon: '🎓', fly: '',
    howto: 'Learn to race one move at a time.', tip: 'Skip is always in the corner.',
  };
  get finishZ() { return this.finAt ?? 1e9; }
  constructor(game, seed) {
    super(game, seed);
    this.duration = 1e9;
    this.lesson = 'go'; this.passed = false; this.touch = false;
    this.roadFrom = 0; this.rowAt = 0; this.stuckT = 0;
    this.n = { lanes: 0, clean: 0, hops: 0, tricks: 0 };
  }
  get timeLeft() { return null; }
  isOver() { return false; } // main.js ends it when the last lesson is passed
  get player() { return this.game.karts.find((k) => !k.isBot); }
  get stepId() { return this.lesson; }
  gen(r, ci, z0) {
    const items = lessonChunk(z0 >= this.roadFrom ? this.lesson : 'open', r, ci, z0);
    return this.finAt ? items.filter((it) => it.z < this.finAt - 14) : items;
  }
  spawn(karts) {
    super.spawn(karts);
    // the other karts wait off the road until the lessons that need them
    for (const k of karts) if (k.isBot) { k.out = true; k.syncMesh(0, 0); }
  }
  // main.js calls this when a lesson's card comes up
  setLesson(id, touch) {
    const p = this.player;
    this.lesson = id; this.passed = false; this.touch = !!touch; this.stuckT = 0;
    this.n = { lanes: 0, clean: 0, hops: 0, tricks: 0 };
    this.sawFast = false; this.dirty = false; this.zapped = false; this.brakeT = 0;
    if (!p) return;
    if (id === 'finish') this.finAt = (Math.floor((p.z + 40) / 40) + 1) * 40 + TUT_FINISH;
    this.track.finishZ = this.finAt ?? null;
    // new road from the next stretch on; clear what is left of the old lesson in between
    this.roadFrom = this.track.rebuildFrom(p.z + 28);
    // (from the kart's own nose on: a learner parked against the last lesson's row must not stay
    // walled in while the card asks for something else)
    for (const it of this.track.allItems()) if (it.z > p.z && (it.type === 'wall' || it.type === 'block')) this.track.take(it);
    this.rowAt = this.roadFrom + LESSON_ROW;
    const bots = this.game.karts.filter((k) => k.isBot);
    if (id === 'dash') p.energy = Math.max(p.energy, DASH_COST + 10);
    if (id === 'zap') {
      // one kart pulls out just ahead, close enough to Zap
      const t = bots[0];
      if (t) { t.out = false; t.place(p.lane, p.z + 11); t.speed = p.speed; this.target = t; }
      p.energy = Math.max(p.energy, ZAP_COST + 5);
    }
    if (id === 'finish') {
      // everyone lines up beside you for a real race to the line
      const free = [0, 1, 2, 3, 4].filter((l) => l !== p.lane);
      bots.forEach((k, i) => { k.out = false; k.place(free[i % free.length], p.z - 1 - i); k.speed = p.speed; k.energy = 0; });
      this.target = null;
    }
  }
  onTrick(k, n) { super.onTrick(k, n); if (n > 0 && !k.isBot) this.n.tricks++; }
  onCrash(k) { super.onCrash(k); if (k && !k.isBot) this.dirty = true; }
  closeCall(k, it, over) { const first = !(it.close && it.close.has(k)); super.closeCall(k, it, over); if (first && over && !k.isBot && it.type === 'wall') this.n.hops++; }
  onZap(k, t) { super.onZap(k, t); if (!k.isBot) this.zapped = true; }
  // the other karts never Zap or shove the learner before the race at the end
  botWantsZap(k) { return this.lesson === 'finish' && super.botWantsZap(k); }
  botWantsDash(k) { return this.lesson === 'finish' && super.botWantsDash(k); }
  botControls(k, dt, skill) {
    if (k === this.target) return { go: 1, back: 0, left: false, right: false, jump: false, action: false };
    return super.botControls(k, dt, skill);
  }
  modeUpdate(dt, karts, t) {
    super.modeUpdate(dt, karts, t);
    const p = this.player;
    if (!p) return;
    if (p.lane !== this.lastLane) { if (this.lastLane !== undefined) this.n.lanes++; this.lastLane = p.lane; }
    // not getting anywhere (parked against a barrier): the card adds a line on how to get past
    const moved = p.z - (this.prevZ ?? p.z); this.prevZ = p.z;
    this.stuckT = moved < dt * 3 && p.stun <= 0 && !p.falling && this.lesson !== 'go' ? this.stuckT + dt : 0;
    if (this.stuckT > 0.4) this.dirty = true;
    // the kart to Zap stays just ahead until it is hit
    const tg = this.target;
    if (tg && !this.zapped) { tg.z = Math.max(p.z + 8, Math.min(p.z + 12, tg.z)); tg.speed = p.speed; }
    if (this.passed) return;
    // crossing a row of barriers: was it clean, and was it a Dash?
    let crossed = false, dashed = false;
    while (p.z - 2 > this.rowAt) { crossed = true; this.rowAt += 40; }
    if (crossed) { dashed = p.phasing; this.n.clean = this.dirty ? 0 : this.n.clean + 1; this.dirty = false; }
    let ok = false;
    switch (this.lesson) {
      case 'go':
        if (p.speed > 18) this.sawFast = true;
        // on a phone the kart drives itself, so the lesson is the brake: slow down from speed, or
        // (for a player who grabs BRAKE before the kart has got going) just hold it for a second
        if (this.touch && p.braking) this.brakeT = (this.brakeT || 0) + dt;
        ok = this.touch ? (this.sawFast && p.speed < 12) || this.brakeT > 1 : p.speed > 14;
        break;
      case 'lane': ok = this.n.lanes >= 2; break;
      case 'dodge': ok = this.n.clean >= 2; break;
      case 'jump': ok = this.n.hops >= 2; break;
      case 'trick': ok = this.n.tricks > 0; break;
      case 'dash': ok = crossed && dashed; if (p.energy < DASH_COST && p.dashT <= 0) p.energy = DASH_COST + 5; break;
      case 'zap': ok = this.zapped; if (p.energy < ZAP_COST) p.energy = ZAP_COST + 5; break;
      case 'finish': ok = !!p.finished; break;
      default: break;
    }
    if (ok) {
      this.passed = true;
      sfx.item();
      this.game.particles.emit(p.x, 2, p.z, 0x69db7c, 14, 5);
    }
  }
  hudText(k) { return this.lesson === 'finish' ? super.hudText(k) : ''; }
  standing(k) { return this.lesson === 'finish' ? super.standing(k) : k.isBot ? 0 : 1; }
}

export const RACE_MODES = [RaceMode, FrostRaceMode, SkyRaceMode, NeonRaceMode];
export const STAR_MODES = [StarMode, FrostStarMode, SkyStarMode, NeonStarMode, RoyaleStarMode, TeamStarMode];
export const PARTY_MODES = [LavaMode, BombMode];
export const MODES = [...RACE_MODES, ...STAR_MODES, ...PARTY_MODES];
// what a match is made of (Setup > Rounds). Racing is the default; Lava Escape is a race too.
export const ROUND_SETS = { race: [...RACE_MODES, LavaMode], star: [...STAR_MODES, ...PARTY_MODES], all: MODES };
