// The six round types, all played on lane tracks. Each mode sets its own course,
// scoring and look, and tells CPU drivers what to aim for.
import * as THREE from 'three';
import { LANES, LANE_W, laneX } from './kart.js';
import { Track, hazardRow, coinLine, pickLanes, weighted, CHUNK } from './track.js';
import { mesh, toon, tree, pine, rock, cactus, lollipop, gumdrop, snowman, volcanoRock, cloud, balloon, mesa } from './world.js';
import { sfx } from './audio.js';

const at = (r, a, b) => a + r() * (b - a);

class Mode {
  constructor(game, seed) {
    this.game = game;
    this.seed = seed ?? Math.floor(Math.random() * 1e9);
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.time = 0;
    this.duration = 45;
    this.scores = new Map();
    this.coins = new Map();
    this.dashMul = 1;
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
  onCoin(k, it) { const n = (this.coins.get(k) || 0) + (it.value || 1); this.coins.set(k, n); k.coinBonus = Math.min(0.1, n * 0.01); }
  gen(r, ci, z0) {
    const out = [];
    for (let z = z0 + 6; z < z0 + CHUNK; z += 14) {
      const row = hazardRow(r, z);
      out.push(...row);
      const free = [0, 1, 2, 3, 4].filter((l) => !row.some((h) => h.lane === l));
      if (r() < 0.6) out.push(...coinLine(free[Math.floor(r() * free.length)], z - 5, 4));
      if (r() < 0.2) out.push({ type: 'boost', lane: free[Math.floor(r() * free.length)], z: z + 5 });
    }
    if (ci % 2 === 0) for (const l of pickLanes(r, 3)) out.push({ type: 'item', lane: l, z: z0 + 34 });
    return out;
  }

  spawn(karts) {
    const order = [2, 1, 3, 0, 4];
    karts.forEach((k, i) => k.place(order[i % 5], -Math.floor(i / 5) * 6));
    this.track.ensure(-40, 260);
  }

  frontZ(karts) { let m = -1e9; for (const k of karts) if (!k.out) m = Math.max(m, k.z); return m; }
  backZ(karts) { let m = 1e9; for (const k of karts) if (!k.out) m = Math.min(m, k.z); return m === 1e9 ? 0 : m; }

  update(dt, karts, t) {
    this.time += dt;
    this.track.ensure(this.backZ(karts) - 40, this.frontZ(karts) + 260);
    for (const k of karts) {
      if (k.out) continue;
      this.collideItems(k);
      if (k.y < -12 && !k.falling) this.onFall(k);
    }
    this.track.animate(t, dt);
    this.animRollers(dt);
    this.modeUpdate(dt, karts, t);
  }
  modeUpdate() {}

  // items near z, plus snowballs rolling toward the pack
  *candidates(z, pad) {
    for (const it of this.track.near(z, pad)) if (it.type !== 'roller') yield it;
    for (const it of this.track.allItems()) if (it.type === 'roller' && Math.abs(this.rollerZ(it) - z) < pad + 2) yield it;
  }
  collideItems(k) {
    const g = this.game;
    for (const it of this.candidates(k.z, 2.5)) {
      if (it.taken) continue;
      const iz = it.type === 'roller' ? this.rollerZ(it) : it.z;
      const dz = k.z - iz;
      const dx = Math.abs(k.x - it.x);
      const reach = 1.5 * k.scale;
      switch (it.type) {
        case 'coin':
          if (Math.abs(dz) < 1.6 && (dx < reach || (k.magnet > 0 && dx < LANE_W * 1.6)) && k.y < 2.8 + (it.h || 0)) {
            this.track.take(it); g.netEvent('take', it.id);
            this.onCoin(k, it);
            g.particles.emit(it.x, 1.2, it.z, 0xffd43b, it.value > 1 ? 20 : 6, 4);
            sfx.coin();
          }
          break;
        case 'item':
          if (Math.abs(dz) < 1.5 && dx < reach && k.y < 3) { this.track.take(it); g.netEvent('take', it.id); g.giveItem(k); }
          break;
        case 'boost':
          if (dz > -0.5 && dz < 5 && dx < reach && k.y < 0.4) { if (k.boost < 0.3) sfx.boost(); k.boost = Math.max(k.boost, 1.1); }
          break;
        case 'ramp':
          if (dz > -2.2 && dz < 2.2 && dx < reach && k.grounded) { k.vy = 15; k.grounded = false; sfx.hop(); }
          break;
        case 'oil':
          if (Math.abs(dz) < 1.5 && dx < reach && k.grounded && !it.hits.has(k)) { it.hits.add(k); if (k.hit(0.6, 0.55)) g.particles.emit(k.x, 0.5, k.z, 0x9775fa, 10, 4); }
          break;
        case 'wall':
        case 'block':
        case 'roller': {
          const h = it.type === 'wall' ? 1.0 : it.type === 'roller' ? 2.2 : 2.9;
          if (Math.abs(dz) < 1.3 * k.scale && dx < reach && k.y < h && !it.hits.has(k)) {
            it.hits.add(k);
            if (k.mega > 0 || k.comet > 0) { this.track.take(it); g.netEvent('take', it.id); g.particles.emit(it.x, 1, iz, 0xff922b, 22, 9, 6); sfx.shock(); break; }
            if (k.hit(it.type === 'wall' ? 0.9 : 1.2, 0.15)) {
              if (it.type !== 'roller') k.z = Math.min(k.z, iz - 1.4);
              g.particles.emit(k.x, 1, k.z + 1, 0xffffff, 14, 6);
            }
          }
          break;
        }
        case 'gate':
          if (Math.abs(dz) < 1.2 && dx < 1.5 && !it.hits.has(k)) { it.hits.add(k); this.onGate(k, it); }
          break;
        default: break;
      }
    }
  }
  rollerZ(it) { return it.z - (it.v || 8) * this.time; }
  animRollers(dt) {
    for (const it of this.track.allItems()) if (it.type === 'roller' && it.mesh) { it.mesh.position.z = this.rollerZ(it); it.mesh.rotation.x -= dt * 6; }
  }

  onFall(k) {
    k.falling = true;
    sfx.fall();
    setTimeout(() => {
      if (this.disposed) return;
      let z = k.z - 14;
      let lane = k.lane;
      for (let tries = 0; tries < 12; tries++) {
        const free = [2, 1, 3, 0, 4].find((l) => this.track.groundAt(laneX(l), z) && this.track.groundAt(laneX(l), z + 3));
        if (free !== undefined) { lane = free; break; }
        z -= 6;
      }
      k.place(lane, z);
      k.ghost = 1.5;
    }, 900);
  }

  respawnFromGameKeep() {}

  dispose() {
    this.disposed = true;
    this.game.scene.remove(this.root);
    this.root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
  }

  // ---- CPU drivers
  itemCost(it, k) {
    switch (it.type) {
      case 'wall': return 5; case 'block': return 12; case 'oil': return 3; case 'roller': return 12; case 'gap': return 14;
      case 'coin': return -0.8 * (it.value || 1); case 'item': return -2; case 'boost': return -1.5; case 'ramp': return -0.5;
      case 'gate': return -6;
      default: return 0;
    }
  }
  laneBias() { return 0; }
  botThrottle() { return { go: 1, back: 0 }; }
  botControls(k, dt, skill) {
    const m = k.botMemo;
    const c = { ...this.botThrottle(k), left: false, right: false, jump: false };
    m.cd = (m.cd || 0) - dt;
    const look = 6 + Math.max(8, k.speed) * 0.9;
    const cost = [0, 0, 0, 0, 0].map((_, l) => Math.abs(l - k.lane) * 0.4 + this.laneBias(k, l));
    let jumpNow = false;
    m.seen = m.seen || new Map();
    for (const it of this.candidates(k.z + look / 2, look / 2 + 2)) {
      if (it.taken) continue;
      const iz = it.type === 'roller' ? this.rollerZ(it) : it.z;
      const d = iz - k.z;
      if (d < -1 || d > look) continue;
      if (!m.seen.has(it.id)) m.seen.set(it.id, Math.random() < skill);
      if (!m.seen.get(it.id)) continue;
      const w = this.itemCost(it, k) * (1.3 - d / look);
      cost[it.lane] += w;
      if (it.lane === k.lane) {
        const jd = k.speed * 0.26 + 1.2;
        if ((it.type === 'wall' || it.type === 'oil' || it.type === 'gap') && d > 0 && d < jd) jumpNow = true;
      }
    }
    if (m.cd <= 0) {
      let best = k.lane;
      for (let l = 0; l < LANES; l++) if (cost[l] < cost[best] - 0.5) best = l;
      if (best < k.lane) c.left = true;
      else if (best > k.lane) c.right = true;
      if (c.left || c.right) m.cd = 0.45 - skill * 0.3;
    }
    if (jumpNow && k.grounded) c.jump = true;
    if (m.seen.size > 400) m.seen.clear();
    return c;
  }
  // ---- online sync
  netState() { return {}; }
  applyNet() {}
  clientUpdate(dt, t, karts) {
    if (karts.length) this.track.ensure(this.backZ(karts) - 40, this.frontZ(karts) + 260);
    this.track.animate(t, dt);
    this.animRollers(dt);
  }
}

// ---------------------------------------------------------------- shared theme bits
const meadowDecor = [() => tree(0x51cf66), () => tree(0x94d82d), () => tree(0x40c057), () => rock(0xadb5bd), () => { const b = balloon(); b.position.y = 10 + Math.random() * 8; return b; }];

// =====================================================================
// 1. RACE: Sunny Sprint
// =====================================================================
export class RaceMode extends Mode {
  static info = {
    id: 'race', name: 'Sunny Sprint', icon: '🏁',
    howto: 'First to the finish line wins! Dash between lanes, hop over low walls, and hit the arrow pads. Each coin makes you a tiny bit faster.',
    tip: 'Crates are too tall to hop. Dash around them!',
    theme: {
      sky: [0x3d9bff, 0xcfeaff], fog: 0xcfeaff, sun: 0xfff4d6, music: 262,
      road: '#5c5f7a', roadSpeck1: '#6a6d8a', roadSpeck2: '#50536c', ground: '#5fd068', groundDots: ['#4cc15a', '#7ee28a', '#ffffff', '#ffe066'],
      curb: [0xff3d6e, 0xffffff], decor: meadowDecor, decorCount: 12,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 140;
    this.finishOrder = [];
    this.firstFinish = null;
  }
  get finishZ() { return 900; }
  gen(r, ci, z0) {
    const out = [];
    if (z0 > 900) return out;
    for (let z = z0 + 6; z < z0 + CHUNK; z += 13) {
      const row = hazardRow(r, z, { blocked: [1, 3], types: { wall: 3, block: 2, oil: 1 } });
      out.push(...row);
      const free = [0, 1, 2, 3, 4].filter((l) => !row.some((h) => h.lane === l));
      if (r() < 0.65) out.push(...coinLine(free[Math.floor(r() * free.length)], z - 5.5, 3));
      if (r() < 0.25) out.push({ type: r() < 0.5 ? 'boost' : 'ramp', lane: free[Math.floor(r() * free.length)], z: z + 5 });
    }
    if (ci % 2 === 1) for (const l of pickLanes(r, 3)) out.push({ type: 'item', lane: l, z: z0 + 2 });
    return out;
  }
  modeUpdate(dt, karts) {
    for (const k of karts) {
      if (!k.finished && k.z >= 900) {
        k.finished = true; this.finishOrder.push(k);
        if (this.firstFinish === null) this.firstFinish = this.time;
        this.game.toast(`${k.name} finished #${this.finishOrder.length}!`, k.css);
        sfx.win();
      }
    }
  }
  standing(k) { return k.finished ? 1e6 - this.finishOrder.indexOf(k) * 1000 : k.z; }
  isOver() {
    const g = this.game.karts;
    if (g.every((k) => k.finished)) return true;
    if (g.filter((k) => !k.isBot).every((k) => k.finished) && this.finishOrder.length) return true;
    if (this.firstFinish !== null && this.time - this.firstFinish > 15) return true;
    return this.time >= this.duration;
  }
  get timeLeft() { return this.firstFinish !== null ? Math.max(0, 15 - (this.time - this.firstFinish)) : null; }
  hudText(k) { return k.finished ? `🏁 #${this.finishOrder.indexOf(k) + 1}` : `${Math.max(0, Math.min(99, Math.floor((k.z / 900) * 100)))}% · 🪙${this.coins.get(k) || 0}`; }
  botThrottle(k) { return { go: k.finished ? 0 : 1, back: 0 }; }
}

// =====================================================================
// 2. COINS: Coin Canyon
// =====================================================================
export class CoinMode extends Mode {
  static info = {
    id: 'coins', name: 'Coin Canyon', icon: '🪙',
    howto: 'Grab the most coins in 45 seconds. Big coins are worth 5. Ram someone from behind to steal 2 of their coins!',
    tip: 'The crown leader loses 3 coins per hit.',
    theme: {
      sky: [0xff8a3d, 0xffe8cc], fog: 0xffd8a8, sun: 0xffe3bf, music: 247,
      road: '#c9773a', roadSpeck1: '#d98b4d', roadSpeck2: '#b5672d', ground: '#f4a261', groundDots: ['#e76f51', '#f8c291', '#ffd8a8'],
      curb: [0xffffff, 0xf76707], decor: [cactus, cactus, () => rock(0xd9480f), () => mesa(0xe8590c), () => mesa(0xd9480f)], decorCount: 9,
    },
  };
  gen(r, ci, z0) {
    const out = [];
    for (let z = z0 + 4; z < z0 + CHUNK; z += 12) {
      const row = r() < 0.6 ? hazardRow(r, z + 6, { blocked: [1, 2], types: { wall: 3, block: 2, oil: 1 } }) : [];
      out.push(...row);
      for (const l of pickLanes(r, 2)) if (!row.some((h) => h.lane === l)) out.push(...coinLine(l, z, 4, 2.6));
    }
    if (r() < 0.45) out.push({ type: 'coin', lane: Math.floor(r() * 5), z: z0 + 20, value: 5, h: 1.6 });
    if (ci % 2 === 0) for (const l of pickLanes(r, 2)) out.push({ type: 'item', lane: l, z: z0 + 2 });
    return out;
  }
  onCoin(k, it) { this.add(k, it.value || 1); }
  onBump(back, front, rel) {
    if (rel < 4) return;
    if (front.shield > 0) return;
    const n = Math.min(this.score(front), front.hasCrown ? 3 : 2);
    if (n <= 0) return;
    this.add(front, -n); this.add(back, n);
    this.game.toast(`${back.name} stole ${n} from ${front.name}!`, back.css);
    this.game.particles.emit(front.x, 1.5, front.z, 0xffd43b, 12, 5);
  }
  hudText(k) { return `🪙 ${this.score(k)}`; }
  itemCost(it, k) { return it.type === 'coin' ? -2 * (it.value || 1) : super.itemCost(it, k); }
}

// =====================================================================
// 3. LAVA: Lava Escape
// =====================================================================
export class LavaMode extends Mode {
  static info = {
    id: 'lava', name: 'Lava Escape', icon: '🌋',
    howto: 'A wall of lava is chasing you and it keeps speeding up! Get caught and you\'re out. Last kart driving wins.',
    tip: 'Every hit slows you down. Dodge everything!',
    theme: {
      sky: [0x5f1e1e, 0xff8787], fog: 0x7a2e2e, sun: 0xffc9a8, music: 175,
      road: '#3b3540', roadSpeck1: '#4a434f', roadSpeck2: '#2c2730', ground: '#2b2222', groundDots: ['#ff6b00', '#ffd43b', '#e03131', '#3b2f2f'],
      curb: [0xffa94d, 0x343a40], decor: [volcanoRock, volcanoRock, () => rock(0x3b2f2f)], decorCount: 10,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 100;
    this.lavaZ = -45;
    this.elim = new Map();
    const lava = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(60, 9, 4), new THREE.MeshStandardMaterial({ color: 0xff5a00, emissive: 0xff3300, emissiveIntensity: 1.2, roughness: 0.4 }));
    wall.position.y = 3; lava.add(wall);
    for (let i = 0; i < 14; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(at(Math.random, 1.2, 2.6), 14, 10), new THREE.MeshStandardMaterial({ color: 0xffa94d, emissive: 0xff6b00, emissiveIntensity: 1 }));
      b.position.set(-25 + i * 3.8, 7 + Math.random() * 2, 1); lava.add(b);
    }
    const glow = new THREE.PointLight(0xff6b00, 300, 40); glow.position.set(0, 4, 4); lava.add(glow);
    this.lava = lava; this.root.add(lava);
  }
  lavaSpeed() { return Math.min(34, 17 + this.time * 0.42); }
  gen(r, ci, z0) {
    const out = [];
    for (let z = z0 + 5; z < z0 + CHUNK; z += 11) {
      const row = hazardRow(r, z, { blocked: [2, 3], types: { wall: 3, block: 3, oil: 1 } });
      out.push(...row);
      const free = [0, 1, 2, 3, 4].filter((l) => !row.some((h) => h.lane === l));
      if (r() < 0.35) out.push({ type: 'boost', lane: free[Math.floor(r() * free.length)], z: z + 5 });
      else if (r() < 0.5) out.push(...coinLine(free[Math.floor(r() * free.length)], z - 5, 3));
    }
    if (ci % 3 === 0) for (const l of pickLanes(r, 2)) out.push({ type: 'item', lane: l, z: z0 + 2 });
    return out;
  }
  modeUpdate(dt, karts, t) {
    this.lavaZ += this.lavaSpeed() * dt;
    this.lava.position.set(0, 0, this.lavaZ);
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
  onFall(k) { super.onFall(k); }
  standing(k) { return k.out ? this.elim.get(k) || 0 : 1e5 + k.z; }
  isOver() { const alive = this.game.karts.filter((k) => !k.out).length; return alive <= (this.game.karts.length > 1 ? 1 : 0) || this.time >= this.duration; }
  hudText(k) { return k.out ? '🔥 OUT' : `${Math.max(0, Math.floor(k.z - this.lavaZ))}m ahead`; }
  netState() { return { lz: +this.lavaZ.toFixed(2) }; }
  applyNet(s) { this.lavaZ = s.lz; }
  clientUpdate(dt, t, karts) { super.clientUpdate(dt, t, karts); this.lava.position.set(0, 0, this.lavaZ); }
}

// =====================================================================
// 4. SLALOM: Frosty Slalom (icy: dashing is slower)
// =====================================================================
export class SlalomMode extends Mode {
  static info = {
    id: 'slalom', name: 'Frosty Slalom', icon: '❄️',
    howto: 'Drive through the blue flag gates to score. The ice makes dashing slow, so plan ahead! Watch out for rolling snowballs.',
    tip: 'Ramming someone shoves them past their gate.',
    theme: {
      sky: [0x1c2c5b, 0x7b8ff7], fog: 0x3a4a8f, sun: 0xd0ebff, music: 220, night: true,
      road: '#cfe3ff', roadSpeck1: '#e7f1ff', roadSpeck2: '#b7d0f2', ground: '#eef5ff', groundDots: ['#ffffff', '#d0ebff', '#c5d8f5'],
      curb: [0x3d9bff, 0xffffff], decor: [() => pine(0x2b8a3e, true), () => pine(0x2f9e44, true), snowman], decorCount: 12,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 50;
    this.dashMul = 0.5;
  }
  gen(r, ci, z0) {
    const out = [];
    let last = Math.floor(r() * 5);
    for (let z = z0 + 4; z < z0 + CHUNK; z += 13) {
      const lane = Math.max(0, Math.min(4, last + Math.floor(r() * 5) - 2));
      last = lane;
      out.push({ type: 'gate', lane, z });
      if (r() < 0.5) {
        const others = [0, 1, 2, 3, 4].filter((l) => l !== lane);
        out.push({ type: r() < 0.6 ? 'oil' : 'wall', lane: others[Math.floor(r() * others.length)], z: z + 6 });
      }
    }
    if (r() < 0.55) out.push({ type: 'roller', lane: Math.floor(r() * 5), z: z0 + 30 + 200, v: 10 });
    if (ci % 2 === 0) out.push({ type: 'item', lane: Math.floor(r() * 5), z: z0 + 10 });
    return out;
  }
  onGate(k) { this.add(k, 1); sfx.coin(); this.game.particles.emit(k.x, 2.5, k.z, 0x74c0fc, 12, 4); }
  hudText(k) { return `🚩 ${this.score(k)}`; }
}

// =====================================================================
// 5. SKY: Cloud Hopper (holes in the road)
// =====================================================================
export class SkyMode extends Mode {
  static info = {
    id: 'sky', name: 'Cloud Hopper', icon: '☁️',
    howto: 'Race across a road in the sky that has holes in it! Hop over the gaps or dash around them. Fall and you lose time.',
    tip: 'Going faster means longer jumps.',
    theme: {
      sky: [0x74c0fc, 0xfff3bf], fog: 0xdbe4ff, sun: 0xffffff, music: 196,
      road: '#8f7bff', roadSpeck1: '#9d8cff', roadSpeck2: '#7f6af0', ground: null, groundDots: [], roadDepth: 1.2,
      curb: [0xff7ac3, 0xffd43b, 0x74c0fc],
      decor: [() => { const c = cloud(); c.position.y = -12 - Math.random() * 10; c.scale.setScalar(2.5); return c; }, () => { const b = balloon(); b.position.y = 4 + Math.random() * 10; return b; }],
      decorCount: 8, finishText: 'GOAL',
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 140;
    this.finishOrder = [];
    this.firstFinish = null;
  }
  get finishZ() { return 700; }
  gen(r, ci, z0) {
    const out = [];
    if (z0 > 700) return out;
    for (let z = z0 + 6; z < z0 + CHUNK; z += 13) {
      const lanes = pickLanes(r, 2 + Math.floor(r() * 3));
      const len = at(r, 4, 7);
      for (const l of lanes) out.push({ type: 'gap', lane: l, z, len });
      const free = [0, 1, 2, 3, 4].filter((l) => !lanes.includes(l));
      if (r() < 0.6) out.push(...coinLine(lanes[0], z + 0.5, 2, 2.5, { h: 1.6 }));
      if (r() < 0.3) out.push({ type: 'boost', lane: free[Math.floor(r() * free.length)], z: z - 6 });
      if (r() < 0.25) out.push({ type: 'wall', lane: free[Math.floor(r() * free.length)], z: z + len + 3 });
    }
    if (ci % 2 === 1) for (const l of pickLanes(r, 2)) out.push({ type: 'item', lane: l, z: z0 + 1 });
    return out;
  }
  modeUpdate() {
    for (const k of this.game.karts) {
      if (!k.finished && k.z >= 700) {
        k.finished = true; this.finishOrder.push(k);
        if (this.firstFinish === null) this.firstFinish = this.time;
        this.game.toast(`${k.name} reached the goal #${this.finishOrder.length}!`, k.css);
        sfx.win();
      }
    }
  }
  standing(k) { return k.finished ? 1e6 - this.finishOrder.indexOf(k) * 1000 : k.z; }
  isOver() { return RaceMode.prototype.isOver.call(this); }
  get timeLeft() { return this.firstFinish !== null ? Math.max(0, 15 - (this.time - this.firstFinish)) : null; }
  hudText(k) { return k.finished ? `🏁 #${this.finishOrder.indexOf(k) + 1}` : `${Math.max(0, Math.min(99, Math.floor((k.z / 700) * 100)))}%`; }
  botThrottle(k) { return { go: k.finished ? 0 : 1, back: 0 }; }
}

// =====================================================================
// 6. BOMB: Hot Potato
// =====================================================================
export class BombMode extends Mode {
  static info = {
    id: 'bomb', name: 'Hot Potato', icon: '💣',
    howto: 'One kart carries a bomb. Bump into anyone to pass it on before it blows! Whoever gets blown up the fewest times wins.',
    tip: 'Carrying the bomb makes you faster. Hit the brakes to let someone run into you!',
    theme: {
      sky: [0xf783ac, 0xfff0f6], fog: 0xffdeeb, sun: 0xffffff, music: 294,
      road: '#b197fc', roadSpeck1: '#c0abff', roadSpeck2: '#9f85f0', ground: '#ffc9de', groundDots: ['#ffffff', '#d0bfff', '#a5d8ff', '#ffe066'],
      curb: [0xff3d6e, 0xffffff], decor: [lollipop, lollipop, gumdrop, gumdrop, () => { const c = cloud(); c.position.y = 20; return c; }], decorCount: 12,
    },
  };
  constructor(game, seed) {
    super(game, seed);
    this.duration = 60;
    this.holder = null; this.fuse = 0; this.wait = 2; this.passCd = 0;
    this.booms = new Map();
    const bomb = new THREE.Group();
    bomb.add(mesh(new THREE.SphereGeometry(0.75, 20, 16), 0x212529, { opts: { roughness: 0.25, metalness: 0.3 } }));
    const fuse = mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 6), 0xc9a26a); fuse.position.y = 0.85; bomb.add(fuse);
    this.spark = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd43b }));
    this.spark.position.y = 1.15; bomb.add(this.spark);
    bomb.visible = false;
    this.bomb = bomb; this.root.add(bomb);
  }
  gen(r, ci, z0) {
    const out = [];
    for (let z = z0 + 8; z < z0 + CHUNK; z += 16) {
      const row = hazardRow(r, z, { blocked: [1, 2], types: { wall: 3, block: 1, oil: 2 } });
      out.push(...row);
      const free = [0, 1, 2, 3, 4].filter((l) => !row.some((h) => h.lane === l));
      if (r() < 0.3) out.push({ type: 'boost', lane: free[Math.floor(r() * free.length)], z: z + 6 });
    }
    if (ci % 2 === 0) for (const l of pickLanes(r, 2)) out.push({ type: 'item', lane: l, z: z0 + 2 });
    return out;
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
    for (const k of karts) k.speedMul = k === this.holder ? 1.12 : k.speedMul;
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
  onBump(back, front) {
    if (!this.holder || this.passCd > 0) return;
    const other = this.holder === back ? front : this.holder === front ? back : null;
    if (!other) return;
    this.holder = other; this.passCd = 1;
    this.game.toast(`${other.name} has the bomb!`, other.css);
    sfx.bump();
  }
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
  nearest(k) {
    let best = null, bd = 1e9;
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

export const MODES = [RaceMode, CoinMode, LavaMode, SlalomMode, SkyMode, BombMode];
