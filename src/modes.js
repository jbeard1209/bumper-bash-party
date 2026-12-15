// The round types. Each mode builds its own level, scores players, and steers CPU karts.
import * as THREE from 'three';
import { KART_RADIUS } from './kart.js';
import {
  mesh, toon, withOutline, circlePlatform, scatter, tree, pine, rock, cactus, lollipop, gumdrop,
  snowman, volcanoRock, cloud, balloon, ItemBoxes, ringTexture, checkerTexture, speckleTexture, patternTexture,
} from './world.js';
import { sfx } from './audio.js';

const rand = (a, b) => a + Math.random() * (b - a);
const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

function circleWall(k, r, inner = 0) {
  const d = Math.hypot(k.pos.x, k.pos.z) || 0.0001;
  const nx = k.pos.x / d, nz = k.pos.z / d;
  const lim = r - KART_RADIUS * k.scale * 0.8;
  if (d > lim) {
    k.pos.x = nx * lim; k.pos.z = nz * lim;
    const vr = k.vel.x * nx + k.vel.z * nz;
    if (vr > 0) { k.vel.x -= nx * vr * 1.6; k.vel.z -= nz * vr * 1.6; if (vr > 9) sfx.bump(); }
  }
  if (inner) {
    const ilim = inner + KART_RADIUS * k.scale;
    if (d < ilim) {
      k.pos.x = nx * ilim; k.pos.z = nz * ilim;
      const vr = k.vel.x * nx + k.vel.z * nz;
      if (vr < 0) { k.vel.x -= nx * vr * 1.6; k.vel.z -= nz * vr * 1.6; }
    }
  }
}

function rectWall(k, hx, hz) {
  const m = KART_RADIUS * k.scale * 0.8;
  if (k.pos.x > hx - m) { k.pos.x = hx - m; if (k.vel.x > 0) k.vel.x *= -0.6; }
  if (k.pos.x < -hx + m) { k.pos.x = -hx + m; if (k.vel.x < 0) k.vel.x *= -0.6; }
  if (k.pos.z > hz - m) { k.pos.z = hz - m; if (k.vel.z > 0) k.vel.z *= -0.6; }
  if (k.pos.z < -hz + m) { k.pos.z = -hz + m; if (k.vel.z < 0) k.vel.z *= -0.6; }
}

function ringSpawns(karts, r) {
  karts.forEach((k, i) => {
    const a = (i / karts.length) * Math.PI * 2 + Math.PI / 2;
    k.place(Math.cos(a) * r, Math.sin(a) * r, Math.atan2(-Math.cos(a), -Math.sin(a)));
  });
}

class Mode {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.time = 0;
    this.duration = 45;
    this.scores = new Map();
    this.camera = 'shared';
    this.grip = 1;
    this.bumpMul = 1;
  }
  get timeLeft() { return Math.max(0, this.duration - this.time); }
  score(k) { return this.scores.get(k) || 0; }
  add(k, n) { this.scores.set(k, this.score(k) + n); }
  groundAt() { return true; }
  applyBounds() {}
  standing(k) { return this.score(k); }
  isOver() { return this.time >= this.duration; }
  hudText(k) { return String(Math.floor(this.score(k))); }
  update() {}
  onBump() {}
  onShock() {}
  onFall(k) { this.respawn(k); }
  respawn(k) {
    const a = Math.random() * Math.PI * 2;
    const keep = { item: k.item, itemCount: k.itemCount, speedMul: k.speedMul, handicapMul: k.handicapMul };
    k.place(Math.cos(a) * 4, Math.sin(a) * 4, Math.random() * 6);
    Object.assign(k, keep);
    k.ghost = 2;
  }
  botTarget() { return { x: 0, z: 0 }; }
  itemSpots(r, n = 4, offset = 0) {
    const s = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + offset; s.push([Math.cos(a) * r, Math.sin(a) * r]); }
    return s;
  }
  dispose() {
    this.game.scene.remove(this.root);
    this.root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
  }
  // nearest opponent helper for bots
  nearestOther(k, karts, filter = () => true) {
    let best = null, bd = Infinity;
    for (const o of karts) {
      if (o === k || o.out || !filter(o)) continue;
      const d = o.pos.distanceToSquared(k.pos);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
}

// =====================================================================
// 1. RACE — Sunny Speedway
// =====================================================================
export class RaceMode extends Mode {
  static info = {
    id: 'race', name: 'Sunny Speedway', icon: '🏁',
    howto: 'Race 3 laps. Hop and hold while steering to drift, then let go for a mini-turbo. Grass slows you down.',
    tip: 'A longer drift gives a bigger boost: blue sparks, then orange.',
    theme: { sky: [0x4dabf7, 0xd0ebff], fog: 0xbfe3ff, sun: 0xfff4d6, music: 262 },
  };
  constructor(game) {
    super(game);
    this.camera = 'split';
    this.laps = 3;
    this.duration = 170;
    this.width = 15;
    const pts = [
      [0, -62], [38, -60], [66, -40], [70, -8], [48, 8], [28, 18], [30, 42], [54, 58], [36, 80],
      [0, 78], [-28, 62], [-38, 34], [-64, 18], [-74, -14], [-56, -44], [-30, -60],
    ].map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    this.N = 700;
    this.samples = this.curve.getSpacedPoints(this.N).slice(0, this.N);
    this.tangents = this.samples.map((_, i) => this.samples[(i + 1) % this.N].clone().sub(this.samples[(i - 1 + this.N) % this.N]).normalize());
    this.progress = new Map();
    this.finishOrder = [];
    this.firstFinishTime = null;
    this.build();
  }
  build() {
    const g = this.root;
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshToonMaterial({ map: speckleTexture('#69db7c', ['#51cf66', '#8ce99a', '#40c057'], 40) }));
    grass.rotation.x = -Math.PI / 2; grass.position.y = -0.02; grass.receiveShadow = true; g.add(grass);
    // road ribbon with curbs
    const W = this.width;
    const mk = (inner, outer, y, mat, vScale) => {
      const pos = [], uv = [], idx = [];
      let dist = 0;
      for (let i = 0; i <= this.N; i++) {
        const p = this.samples[i % this.N], t = this.tangents[i % this.N];
        if (i > 0) dist += p.distanceTo(this.samples[(i - 1) % this.N]);
        const nx = -t.z, nz = t.x;
        pos.push(p.x + nx * inner, y, p.z + nz * inner, p.x + nx * outer, y, p.z + nz * outer);
        uv.push(0, dist / vScale, 1, dist / vScale);
        if (i < this.N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m);
      return m;
    };
    const roadTex = patternTexture((c, s) => {
      c.fillStyle = '#6c6f8a'; c.fillRect(0, 0, s, s);
      for (let i = 0; i < 300; i++) { c.fillStyle = Math.random() < 0.5 ? '#7a7d98' : '#5f6280'; c.fillRect(Math.random() * s, Math.random() * s, 3, 3); }
      c.fillStyle = '#fff'; c.fillRect(s / 2 - 4, 0, 8, s / 2);
    });
    mk(-W / 2, W / 2, 0.01, new THREE.MeshToonMaterial({ map: roadTex, side: THREE.DoubleSide }), 12);
    const curbTex = checkerTexture('#ffffff', '#ff4d6d', 2);
    const curbMat = new THREE.MeshToonMaterial({ map: curbTex, side: THREE.DoubleSide });
    mk(W / 2, W / 2 + 1.4, 0.03, curbMat, 3);
    mk(-W / 2 - 1.4, -W / 2, 0.03, curbMat, 3);
    // start/finish line
    const p0 = this.samples[0], t0 = this.tangents[0];
    const line = new THREE.Mesh(new THREE.PlaneGeometry(W, 2.4), new THREE.MeshToonMaterial({ map: checkerTexture('#ffffff', '#212529', 8) }));
    line.position.set(p0.x, 0.05, p0.z);
    line.rotation.set(-Math.PI / 2, 0, Math.atan2(t0.x, t0.z));
    g.add(line);
    const arch = new THREE.Group();
    const postL = mesh(new THREE.CylinderGeometry(0.5, 0.5, 8, 10), 0xffffff, { outline: 1.1 });
    const postR = postL.clone();
    postL.position.set(-W / 2 - 2, 4, 0); postR.position.set(W / 2 + 2, 4, 0);
    const banner = mesh(new THREE.BoxGeometry(W + 5, 2, 0.6), 0xff4d6d, { outline: 1.04 });
    banner.position.y = 8;
    const bannerTex = patternTexture((c, s) => {
      c.fillStyle = '#ff4d6d'; c.fillRect(0, 0, s, s);
      c.fillStyle = '#fff'; c.font = 'bold 150px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.scale(0.45, 1); c.fillText('FINISH', s / 2 / 0.45, s / 2 + 8);
    });
    bannerTex.repeat.set(3, 1);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W + 4, 1.8), new THREE.MeshBasicMaterial({ map: bannerTex }));
    face.position.set(0, 8, 0.31);
    const face2 = face.clone(); face2.rotation.y = Math.PI; face2.position.z = -0.31;
    arch.add(postL, postR, banner, face, face2);
    arch.position.set(p0.x, 0, p0.z);
    arch.rotation.y = Math.atan2(t0.x, t0.z);
    g.add(arch);
    // boost pads
    this.pads = [];
    const padTex = patternTexture((c, s) => {
      c.fillStyle = '#ffd43b'; c.fillRect(0, 0, s, s);
      c.fillStyle = '#ff922b';
      for (let i = 0; i < 3; i++) { c.beginPath(); const y = i * s / 3; c.moveTo(s * 0.15, y + s / 3); c.lineTo(s / 2, y + 10); c.lineTo(s * 0.85, y + s / 3); c.lineTo(s * 0.7, y + s / 3); c.lineTo(s / 2, y + s / 5); c.lineTo(s * 0.3, y + s / 3); c.fill(); }
    });
    for (const [i, off] of [[120, -3], [300, 3], [470, 0], [610, -3]]) {
      const p = this.samples[i], t = this.tangents[i];
      const nx = -t.z, nz = t.x;
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(4, 5), new THREE.MeshBasicMaterial({ map: padTex }));
      pad.rotation.set(-Math.PI / 2, 0, Math.atan2(t.x, t.z) + Math.PI);
      const x = p.x + nx * off, z = p.z + nz * off;
      pad.position.set(x, 0.06, z); g.add(pad);
      this.pads.push({ x, z, mesh: pad });
    }
    // item boxes rows
    const spots = [];
    for (const i of [70, 250, 400, 560]) {
      const p = this.samples[i], t = this.tangents[i];
      for (const off of [-4.5, 0, 4.5]) spots.push([p.x - t.z * off, p.z + t.x * off]);
    }
    this.items = new ItemBoxes(g, spots);
    // scenery
    const avoid = (x, z) => this.distToTrack(x, z).d < W + 3;
    scatter(g, () => tree([0x51cf66, 0x40c057, 0x94d82d][Math.floor(Math.random() * 3)]), 70, 10, 120, { avoid });
    scatter(g, () => rock(), 20, 10, 120, { avoid });
    scatter(g, cloud, 14, 60, 180, { yMin: 25, yMax: 45, scaleMin: 1, scaleMax: 2 });
    scatter(g, balloon, 10, 20, 90, { yMin: 12, yMax: 22, avoid: () => false });
    // grandstand fence
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const post = mesh(new THREE.BoxGeometry(1, 2, 1), i % 2 ? 0xffffff : 0x4dabf7, { outline: 1.08 });
      post.position.set(Math.cos(a) * 125, 1, Math.sin(a) * 125); g.add(post);
    }
  }
  distToTrack(x, z, hint = -1) {
    let best = 0, bd = Infinity;
    const scan = (i) => { const p = this.samples[(i + this.N) % this.N]; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = (i + this.N) % this.N; } };
    if (hint >= 0) for (let i = hint - 30; i <= hint + 30; i++) scan(i);
    if (hint < 0 || bd > 400) for (let i = 0; i < this.N; i++) scan(i);
    return { i: best, d: Math.sqrt(bd) };
  }
  spawn(karts) {
    const startI = this.N - 12;
    karts.forEach((k, n) => {
      const row = Math.floor(n / 3), col = (n % 3) - 1;
      const i = (startI - row * 5 + this.N) % this.N;
      const p = this.samples[i], t = this.tangents[i];
      k.place(p.x - t.z * col * 4.2, p.z + t.x * col * 4.2, Math.atan2(t.x, t.z));
      this.progress.set(k, { i, lap: 0, finished: false });
    });
  }
  applyBounds(k) {
    const r = Math.hypot(k.pos.x, k.pos.z);
    if (r > 122) { k.pos.multiplyScalar(122 / r); k.vel.multiplyScalar(-0.4); }
  }
  update(dt, karts, t) {
    this.time += dt;
    for (const k of karts) {
      const pr = this.progress.get(k);
      const { i, d } = this.distToTrack(k.pos.x, k.pos.z, pr.i);
      k.offroad = d > this.width / 2 + 1.4;
      if (i < this.N * 0.15 && pr.i > this.N * 0.85) {
        pr.lap++;
        if (pr.lap > 1 && pr.lap <= this.laps && !k.isBot) { this.game.toast(`${k.name}: ${pr.lap === this.laps ? 'FINAL LAP!' : `Lap ${pr.lap}`}`, k.css); sfx.lap(); }
        if (pr.lap > this.laps && !pr.finished) {
          pr.finished = true; this.finishOrder.push(k);
          if (this.firstFinishTime === null) this.firstFinishTime = this.time;
          this.game.toast(`${k.name} finished #${this.finishOrder.length}!`, k.css);
          sfx.win();
        }
      } else if (i > this.N * 0.85 && pr.i < this.N * 0.15) {
        pr.lap--;
      }
      pr.i = i;
      for (const pad of this.pads) {
        if ((k.pos.x - pad.x) ** 2 + (k.pos.z - pad.z) ** 2 < 7 && k.y < 0.5) {
          if (k.boost < 0.3) sfx.boost();
          k.boost = Math.max(k.boost, 0.9);
        }
      }
    }
    this.items.update(dt, karts, t, (k) => this.game.giveItem(k));
  }
  standing(k) {
    const pr = this.progress.get(k);
    if (pr.finished) return 1e6 - this.finishOrder.indexOf(k) * 1000;
    return pr.lap * this.N + pr.i;
  }
  isOver() {
    const all = [...this.progress.values()];
    if (all.every((p) => p.finished)) return true;
    const humansDone = this.game.karts.filter((k) => !k.isBot).every((k) => this.progress.get(k).finished);
    if (humansDone && this.finishOrder.length > 0) return true;
    if (this.firstFinishTime !== null && this.time - this.firstFinishTime > 15) return true;
    return this.time >= this.duration;
  }
  get timeLeft() {
    if (this.firstFinishTime !== null) return Math.max(0, 15 - (this.time - this.firstFinishTime));
    return null;
  }
  hudText(k) {
    const pr = this.progress.get(k);
    if (pr.finished) return `🏁 #${this.finishOrder.indexOf(k) + 1}`;
    return `Lap ${Math.max(1, Math.min(pr.lap, this.laps))}/${this.laps}`;
  }
  botTarget(k) {
    const pr = this.progress.get(k);
    const ahead = 14 + Math.floor(k.speed * 0.4);
    const i = (pr.i + ahead) % this.N;
    const p = this.samples[i], t = this.tangents[i];
    const off = ((k.idx % 3) - 1) * 3 + Math.sin(this.time * 0.3 + k.idx) * 2;
    return { x: p.x - t.z * off, z: p.z + t.x * off, careful: true };
  }
}

// =====================================================================
// 2. COINS — Coin Canyon
// =====================================================================
export class CoinMode extends Mode {
  static info = {
    id: 'coins', name: 'Coin Canyon', icon: '🪙',
    howto: 'Grab the most coins. Big gold coins are worth 5. Ram someone hard to knock coins out of them!',
    tip: 'The crown leader drops extra coins when bumped.',
    theme: { sky: [0xff922b, 0xffe8cc], fog: 0xffd8a8, sun: 0xffe3bf, music: 247 },
  };
  constructor(game) {
    super(game);
    this.r = 30;
    this.duration = 45;
    this.coins = [];
    this.coinGeo = new THREE.CylinderGeometry(0.7, 0.7, 0.2, 16); this.coinGeo.rotateX(Math.PI / 2);
    this.bigGeo = new THREE.CylinderGeometry(1.3, 1.3, 0.3, 20); this.bigGeo.rotateX(Math.PI / 2);
    this.coinMat = toon(0xffd43b, { emissive: 0x4a3200 });
    this.bigMat = toon(0xff922b, { emissive: 0x552200 });
    this.bigTimer = 6;
    this.build();
  }
  build() {
    const g = this.root;
    g.add(circlePlatform(this.r, { texture: ringTexture(['#ffd8a8', '#ffc078']), side: 0xd9480f, rimColors: [0xffffff, 0xf76707] }));
    const sand = new THREE.Mesh(new THREE.CircleGeometry(300, 40), new THREE.MeshToonMaterial({ map: speckleTexture('#f4a261', ['#e76f51', '#f8c291'], 30) }));
    sand.rotation.x = -Math.PI / 2; sand.position.y = -3; sand.receiveShadow = true; g.add(sand);
    scatter(g, cactus, 24, 36, 80, { yMin: -3, yMax: -3 });
    scatter(g, () => rock(0xd9480f), 20, 38, 90, { yMin: -3, yMax: -2, scaleMin: 1.5, scaleMax: 4 });
    // mesas
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand(0, 0.4);
      const h = rand(10, 26);
      const mesa = mesh(new THREE.CylinderGeometry(rand(6, 12), rand(10, 16), h, 9), [0xe8590c, 0xd9480f, 0xf76707][i % 3], { outline: 1.03 });
      mesa.position.set(Math.cos(a) * rand(95, 140), h / 2 - 3, Math.sin(a) * rand(95, 140)); g.add(mesa);
    }
    this.items = new ItemBoxes(g, this.itemSpots(16, 4, Math.PI / 4));
    for (let i = 0; i < 14; i++) this.spawnCoin();
  }
  spawnCoin(x, z, value = 1, vx = 0, vz = 0, vy = 0) {
    if (x === undefined) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * (this.r - 3);
      x = Math.cos(a) * r; z = Math.sin(a) * r;
    }
    const big = value > 1;
    const m = new THREE.Mesh(big ? this.bigGeo : this.coinGeo, big ? this.bigMat : this.coinMat);
    m.castShadow = true;
    this.coinGeo.userData.shared = this.bigGeo.userData.shared = true;
    m.position.set(x, 1, z); this.root.add(m);
    this.coins.push({ mesh: m, x, z, y: vy ? 1.5 : 1, vx, vz, vy, value, delay: vy ? 0.5 : 0 });
  }
  spawn(karts) { ringSpawns(karts, this.r * 0.7); }
  applyBounds(k) { circleWall(k, this.r); }
  update(dt, karts, t) {
    this.time += dt;
    this.bigTimer -= dt;
    if (this.bigTimer <= 0) { this.bigTimer = rand(7, 10); this.spawnCoin(undefined, undefined, 5); this.game.toast('A big coin appeared!', '#ff922b'); }
    if (this.coins.filter((c) => c.value === 1).length < 12 && Math.random() < dt * 2) this.spawnCoin();
    for (let ci = this.coins.length - 1; ci >= 0; ci--) {
      const c = this.coins[ci];
      if (c.vy || c.y > 1) {
        c.vy -= 20 * dt; c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vy * dt;
        const d = Math.hypot(c.x, c.z);
        if (d > this.r - 1.5) { c.x *= (this.r - 1.5) / d; c.z *= (this.r - 1.5) / d; c.vx *= -0.5; c.vz *= -0.5; }
        if (c.y <= 1) { c.y = 1; c.vy = 0; c.vx = c.vz = 0; }
      }
      c.delay = Math.max(0, c.delay - dt);
      c.mesh.position.set(c.x, c.y + Math.sin(t * 3 + ci) * 0.15, c.z);
      c.mesh.rotation.y += dt * 3;
      if (c.delay > 0) continue;
      for (const k of karts) {
        const rr = (c.value > 1 ? 2.2 : 1.7) * k.scale;
        if ((k.pos.x - c.x) ** 2 + (k.pos.z - c.z) ** 2 < rr * rr && k.y < 2 && k.stun <= 0) {
          this.add(k, c.value);
          this.game.particles.emit(c.x, 1.2, c.z, 0xffd43b, c.value > 1 ? 24 : 8);
          sfx.coin();
          this.root.remove(c.mesh);
          this.coins.splice(ci, 1);
          break;
        }
      }
    }
    this.items.update(dt, karts, t, (k) => this.game.giveItem(k));
  }
  dropCoins(k, n, fromX, fromZ) {
    n = Math.min(n, this.score(k));
    if (n <= 0) return;
    this.add(k, -n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnCoin(k.pos.x, k.pos.z, 1, Math.cos(a) * rand(4, 9), Math.sin(a) * rand(4, 9), rand(6, 10));
    }
  }
  onBump(a, b, closing) {
    if (closing < 10) return;
    // whoever was moving slower into the hit is the victim
    const sa = a.speed, sb = b.speed;
    const victim = sa < sb ? a : b;
    if (victim.shield > 0) return;
    const n = Math.floor(closing / 10) + (victim.crown.visible ? 2 : 0);
    this.dropCoins(victim, n);
  }
  onShock(src, hit) { for (const k of hit) this.dropCoins(k, 3); }
  hudText(k) { return `🪙 ${this.score(k)}`; }
  botTarget(k, karts) {
    let best = null, bv = -Infinity;
    for (const c of this.coins) {
      if (c.delay > 0) continue;
      const d = Math.hypot(c.x - k.pos.x, c.z - k.pos.z);
      const v = c.value * 6 - d + (k.botMemo.coinBias || 0);
      if (v > bv) { bv = v; best = c; }
    }
    const rich = this.nearestOther(k, karts, (o) => this.score(o) > this.score(k) + 4);
    if (rich && rich.pos.distanceTo(k.pos) < 10 && Math.random() < 0.6) return { x: rich.pos.x, z: rich.pos.z };
    return best ? { x: best.x, z: best.z } : { x: 0, z: 0 };
  }
}

// =====================================================================
// 3. PAINT — Candy Paint
// =====================================================================
export class PaintMode extends Mode {
  static info = {
    id: 'paint', name: 'Candy Paint', icon: '🎨',
    howto: 'Drive over tiles to paint them your color. Most tiles at the end wins. Shockwave splats a big blob!',
    tip: 'Paint over other players\' tiles to steal them.',
    theme: { sky: [0xf783ac, 0xfff0f6], fog: 0xffdeeb, sun: 0xffffff, music: 294 },
  };
  constructor(game) {
    super(game);
    this.half = 28;
    this.cell = 2;
    this.n = (this.half * 2) / this.cell;
    this.owner = new Int16Array(this.n * this.n).fill(-1);
    this.counts = new Map();
    this.duration = 45;
    this.build();
  }
  build() {
    const g = this.root;
    const base = mesh(new THREE.BoxGeometry(this.half * 2 + 2, 3, this.half * 2 + 2), 0xf8f0fc, { cast: false });
    base.position.y = -1.55; base.receiveShadow = true; g.add(base);
    const geo = new THREE.BoxGeometry(this.cell * 0.94, 0.2, this.cell * 0.94);
    const mat = new THREE.MeshToonMaterial({ color: 0xffffff });
    this.tiles = new THREE.InstancedMesh(geo, mat, this.n * this.n);
    this.tiles.receiveShadow = true;
    const m4 = new THREE.Matrix4();
    const c = new THREE.Color();
    for (let z = 0; z < this.n; z++) for (let x = 0; x < this.n; x++) {
      const i = z * this.n + x;
      m4.makeTranslation(-this.half + (x + 0.5) * this.cell, -0.08, -this.half + (z + 0.5) * this.cell);
      this.tiles.setMatrixAt(i, m4);
      this.tiles.setColorAt(i, c.set((x + z) % 2 ? 0xfff5fb : 0xf3e8ff));
    }
    g.add(this.tiles);
    // candy cane walls
    const h = this.half;
    for (let i = -h; i <= h; i += 2) {
      for (const [x, z] of [[i, -h - 0.6], [i, h + 0.6], [-h - 0.6, i], [h + 0.6, i]]) {
        const p = mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.3, 10), ((i / 2) % 2 === 0) ? 0xff6b6b : 0xffffff, { outline: 1.08 });
        p.position.set(x, 0.65, z); g.add(p);
      }
    }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshToonMaterial({ map: speckleTexture('#ffc9de', ['#fff', '#d0bfff', '#a5d8ff'], 40) }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -3; g.add(floor);
    scatter(g, lollipop, 26, 40, 90, { yMin: -3, yMax: -3, scaleMin: 1.2, scaleMax: 2.4 });
    scatter(g, gumdrop, 40, 36, 100, { yMin: -3, yMax: -3, scaleMin: 1, scaleMax: 3 });
    scatter(g, cloud, 12, 60, 160, { yMin: 22, yMax: 40, scaleMin: 1, scaleMax: 2 });
    this.items = new ItemBoxes(g, [[-14, -14], [14, -14], [-14, 14], [14, 14]]);
  }
  spawn(karts) { ringSpawns(karts, 18); }
  applyBounds(k) { rectWall(k, this.half, this.half); }
  paint(k, x, z, radius) {
    const c = new THREE.Color(k.color);
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor((x - radius + this.half) / this.cell)), x1 = Math.min(this.n - 1, Math.floor((x + radius + this.half) / this.cell));
    const z0 = Math.max(0, Math.floor((z - radius + this.half) / this.cell)), z1 = Math.min(this.n - 1, Math.floor((z + radius + this.half) / this.cell));
    let changed = false;
    for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
      const cx = -this.half + (gx + 0.5) * this.cell, cz = -this.half + (gz + 0.5) * this.cell;
      if ((cx - x) ** 2 + (cz - z) ** 2 > r2) continue;
      const i = gz * this.n + gx;
      if (this.owner[i] === k.idx) continue;
      if (this.owner[i] >= 0) { const prev = this.game.karts.find((o) => o.idx === this.owner[i]); if (prev) this.add(prev, -1); }
      this.owner[i] = k.idx; this.add(k, 1);
      this.tiles.setColorAt(i, c);
      changed = true;
    }
    if (changed) this.tiles.instanceColor.needsUpdate = true;
    return changed;
  }
  update(dt, karts, t) {
    this.time += dt;
    for (const k of karts) {
      if (k.y > 0.5 || k.stun > 0) continue;
      if (this.paint(k, k.pos.x, k.pos.z, 1.9 * k.scale) && !k.isBot && Math.random() < 0.3) sfx.paint();
    }
    this.items.update(dt, karts, t, (k) => this.game.giveItem(k));
  }
  onShock(src) { this.paint(src, src.pos.x, src.pos.z, 7); }
  hudText(k) { return `🎨 ${Math.round((this.score(k) / (this.n * this.n)) * 100)}%`; }
  botTarget(k) {
    const m = k.botMemo;
    m.t = (m.t || 0) - 1 / 60;
    if (!m.target || m.t <= 0 || Math.hypot(m.target.x - k.pos.x, m.target.z - k.pos.z) < 3) {
      let best = null, bd = Infinity;
      for (let s = 0; s < 30; s++) {
        const i = Math.floor(Math.random() * this.owner.length);
        if (this.owner[i] === k.idx) continue;
        const x = -this.half + ((i % this.n) + 0.5) * this.cell, z = -this.half + (Math.floor(i / this.n) + 0.5) * this.cell;
        const d = Math.hypot(x - k.pos.x, z - k.pos.z) + (this.owner[i] >= 0 ? -4 : 0);
        if (d > 4 && d < bd) { bd = d; best = { x, z }; }
      }
      m.target = best || { x: rand(-20, 20), z: rand(-20, 20) };
      m.t = rand(1.5, 3);
    }
    return m.target;
  }
}

// =====================================================================
// 4. KING OF THE HILL — Frosty Summit (slippery ice!)
// =====================================================================
export class HillMode extends Mode {
  static info = {
    id: 'hill', name: 'Frosty Summit', icon: '❄️',
    howto: 'Hold the glowing zone alone to score. If two karts are in it, nobody scores, so bump them out! The ice is slippery.',
    tip: 'The zone moves every 10 seconds. Watch it flash before it jumps.',
    theme: { sky: [0x1c2c5b, 0x5c7cfa], fog: 0x34468a, sun: 0xd0ebff, music: 220, night: true },
  };
  constructor(game) {
    super(game);
    this.r = 32;
    this.duration = 50;
    this.grip = 0.4;
    this.zoneR = 6;
    this.moveTimer = 10;
    this.zone = { x: 0, z: 0 };
    this.holder = null;
    this.build();
  }
  build() {
    const g = this.root;
    g.add(circlePlatform(this.r, { texture: ringTexture(['#e7f5ff', '#d0ebff']), side: 0x5c7cfa, rimColors: [0xffffff, 0x4dabf7] }));
    const snow = new THREE.Mesh(new THREE.CircleGeometry(300, 40), toon(0xe7f5ff));
    snow.rotation.x = -Math.PI / 2; snow.position.y = -3; snow.receiveShadow = true; g.add(snow);
    scatter(g, () => pine(0x2b8a3e, true), 50, 38, 100, { yMin: -3, yMax: -3, scaleMin: 1.2, scaleMax: 2.5 });
    scatter(g, snowman, 8, 36, 60, { yMin: -3, yMax: -3 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const h = rand(40, 70);
      const m = mesh(new THREE.ConeGeometry(rand(25, 40), h, 6), 0x748ffc, { cast: false });
      m.position.set(Math.cos(a) * 160, h / 2 - 3, Math.sin(a) * 160); g.add(m);
      const cap = mesh(new THREE.ConeGeometry(rand(10, 14), h * 0.3, 6), 0xffffff, { cast: false });
      cap.position.set(Math.cos(a) * 160, h - 3 - h * 0.15 + 1, Math.sin(a) * 160); g.add(cap);
    }
    // stars
    const starGeo = new THREE.BufferGeometry();
    const sp = [];
    for (let i = 0; i < 400; i++) { const a = Math.random() * Math.PI * 2, e = rand(0.15, 1.4); sp.push(Math.cos(a) * Math.cos(e) * 350, Math.sin(e) * 350, Math.sin(a) * Math.cos(e) * 350); }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    g.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, fog: false })));
    // zone
    const zg = new THREE.Group();
    this.zoneDisc = new THREE.Mesh(new THREE.CircleGeometry(this.zoneR, 40), new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.35, depthWrite: false }));
    this.zoneDisc.rotation.x = -Math.PI / 2; this.zoneDisc.position.y = 0.06; zg.add(this.zoneDisc);
    this.zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(this.zoneR, this.zoneR, 4, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
    this.zoneWall.position.y = 2; zg.add(this.zoneWall);
    const light = new THREE.PointLight(0xffd43b, 40, 20); light.position.y = 3; zg.add(light);
    this.zoneGroup = zg; g.add(zg);
    this.items = new ItemBoxes(g, this.itemSpots(20, 4));
  }
  spawn(karts) { ringSpawns(karts, this.r * 0.75); }
  applyBounds(k) { circleWall(k, this.r); }
  inZone(k) { return !k.out && k.y < 2 && Math.hypot(k.pos.x - this.zone.x, k.pos.z - this.zone.z) < this.zoneR; }
  update(dt, karts, t) {
    this.time += dt;
    this.moveTimer -= dt;
    if (this.moveTimer <= 0) {
      this.moveTimer = 10;
      let x, z;
      do { const a = Math.random() * Math.PI * 2, r = rand(6, this.r - 9); x = Math.cos(a) * r; z = Math.sin(a) * r; }
      while (Math.hypot(x - this.zone.x, z - this.zone.z) < 14);
      this.zone = { x, z };
      sfx.item();
    }
    this.zoneGroup.position.set(this.zone.x, 0, this.zone.z);
    const inside = karts.filter((k) => this.inZone(k));
    this.contested = inside.length > 1;
    this.holder = inside.length === 1 ? inside[0] : null;
    if (this.holder) this.add(this.holder, dt);
    const col = this.holder ? this.holder.color : this.contested ? 0xffffff : 0xffd43b;
    this.zoneDisc.material.color.set(col); this.zoneWall.material.color.set(col);
    const warn = this.moveTimer < 2 && Math.floor(t * 8) % 2 === 0;
    this.zoneDisc.material.opacity = warn ? 0.1 : 0.4;
    this.zoneWall.rotation.y += dt;
    this.items.update(dt, karts, t, (k) => this.game.giveItem(k));
  }
  hudText(k) { return `⏱ ${this.score(k).toFixed(1)}s${this.holder === k ? ' 👑' : ''}`; }
  botTarget(k, karts) {
    if (this.inZone(k) && this.contested) {
      const o = this.nearestOther(k, karts, (o) => this.inZone(o));
      if (o) return { x: o.pos.x, z: o.pos.z };
    }
    const j = k.botMemo.jit || (k.botMemo.jit = { x: rand(-2, 2), z: rand(-2, 2) });
    return { x: this.zone.x + j.x, z: this.zone.z + j.z, slowNear: true };
  }
}

// =====================================================================
// 5. SUMO — Sky Sumo
// =====================================================================
export class SumoMode extends Mode {
  static info = {
    id: 'sumo', name: 'Sky Sumo', icon: '☁️',
    howto: 'Knock everyone off the floating island! You have 3 lives. The island shrinks over time. Last kart standing wins.',
    tip: 'Mega Kart makes you heavy. Shield makes you an unmovable wall.',
    theme: { sky: [0x74c0fc, 0xfff3bf], fog: 0xdbe4ff, sun: 0xffffff, music: 196 },
  };
  constructor(game) {
    super(game);
    this.r0 = 26; this.r = this.r0; this.rMin = 12;
    this.duration = 75;
    this.lives = new Map();
    this.kos = new Map();
    this.elimAt = new Map();
    this.bumpMul = 1.25;
    this.pending = [];
    this.build();
  }
  build() {
    const g = this.root;
    this.platform = circlePlatform(this.r0, { texture: ringTexture(['#8ce99a', '#69db7c']), side: 0x8d5524, wall: false, rimColors: [0xffffff, 0xff6b6b] });
    g.add(this.platform);
    for (let i = 0; i < 8; i++) {
      const tr = tree(0x51cf66); const a = Math.random() * Math.PI * 2;
      tr.position.set(Math.cos(a) * rand(60, 90), rand(-30, -10), Math.sin(a) * rand(60, 90));
      const isl = mesh(new THREE.ConeGeometry(5, 8, 7), 0x8d5524, { cast: false });
      isl.rotation.x = Math.PI; isl.position.y = -4; tr.add(isl);
      const top = mesh(new THREE.CylinderGeometry(5, 5, 0.8, 10), 0x69db7c, { cast: false });
      top.position.y = -0.4; tr.add(top);
      g.add(tr);
    }
    scatter(g, cloud, 30, 30, 140, { yMin: -40, yMax: -15, scaleMin: 1.5, scaleMax: 3 });
    scatter(g, cloud, 14, 60, 160, { yMin: 15, yMax: 40, scaleMin: 1, scaleMax: 2 });
    scatter(g, balloon, 12, 35, 70, { yMin: 4, yMax: 20 });
    this.items = new ItemBoxes(g, this.itemSpots(9, 3));
  }
  spawn(karts) {
    ringSpawns(karts, this.r0 * 0.6);
    for (const k of karts) { this.lives.set(k, 3); this.kos.set(k, 0); }
  }
  groundAt(x, z) { return Math.hypot(x, z) <= this.r; }
  alive(karts) { return karts.filter((k) => !k.out); }
  update(dt, karts, t) {
    this.time += dt;
    const shrinkT = Math.min(1, Math.max(0, (this.time - 10) / 45));
    this.r = this.r0 + (this.rMin - this.r0) * shrinkT;
    const s = this.r / this.r0;
    this.platform.scale.set(s, 1, s);
    for (const k of karts) {
      if (k.out || k.falling) continue;
      if (k.y < -6) {
        k.falling = true;
        const lives = this.lives.get(k) - 1;
        this.lives.set(k, lives);
        sfx.fall();
        if (k.lastHitBy && this.time - k.lastHitTime < 4 && k.lastHitBy !== k) {
          this.kos.set(k.lastHitBy, this.kos.get(k.lastHitBy) + 1);
          this.game.toast(`${k.lastHitBy.name} knocked off ${k.name}!`, k.lastHitBy.css);
        } else this.game.toast(`${k.name} fell off!`, k.css);
        if (lives <= 0) {
          k.out = true; k.group.visible = false; k.blob.visible = false; this.elimAt.set(k, this.time);
          this.game.toast(`${k.name} is out!`, k.css);
        } else this.pending.push({ k, t: 1.2 });
      }
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) { this.respawn(p.k); this.pending.splice(i, 1); }
    }
    this.items.boxes.forEach((b, i) => { const a = (i / 3) * Math.PI * 2 + this.time * 0.2; b.x = Math.cos(a) * this.r * 0.5; b.z = Math.sin(a) * this.r * 0.5; b.mesh.position.x = b.x; b.mesh.position.z = b.z; });
    this.items.update(dt, karts.filter((k) => !k.out), t, (k) => this.game.giveItem(k));
  }
  standing(k) {
    if (k.out) return this.elimAt.get(k) || 0;
    return 1000 + this.lives.get(k) * 100 + this.kos.get(k);
  }
  isOver() { return this.alive(this.game.karts).length <= 1 || this.time >= this.duration; }
  hudText(k) { return k.out ? '💀 OUT' : `${'❤️'.repeat(this.lives.get(k))}  KO ${this.kos.get(k)}`; }
  botTarget(k, karts) {
    const d = Math.hypot(k.pos.x, k.pos.z);
    if (d > this.r - 5) return { x: 0, z: 0 };
    const o = this.nearestOther(k, karts, (o) => !o.falling && o.ghost <= 0);
    if (!o) return { x: 0, z: 0 };
    const od = Math.hypot(o.pos.x, o.pos.z) || 1;
    // aim slightly past them, toward the edge, to shove them off
    return { x: o.pos.x + (o.pos.x / od) * 3, z: o.pos.z + (o.pos.z / od) * 3 };
  }
}

// =====================================================================
// 6. HAZARD — Lava Spin (reflex dodging)
// =====================================================================
export class HazardMode extends Mode {
  static info = {
    id: 'hazard', name: 'Lava Spin', icon: '🌋',
    howto: 'Spinning beams sweep the arena: HOP over them! Dodge falling rocks (watch for red circles). Score while you\'re not stunned.',
    tip: 'Timing the hop is everything. A Shield blocks one hit.',
    theme: { sky: [0x5f1e1e, 0xff8787], fog: 0x7a2e2e, sun: 0xffc9a8, music: 175 },
  };
  constructor(game) {
    super(game);
    this.r = 22;
    this.pillar = 2.6;
    this.duration = 45;
    this.beams = [];
    this.bombs = [];
    this.bombTimer = 3;
    this.immune = new Map();
    this.hits = new Map();
    this.build();
  }
  build() {
    const g = this.root;
    g.add(circlePlatform(this.r, { texture: ringTexture(['#495057', '#343a40']), side: 0x2b2b2b, rimColors: [0xffa94d, 0x343a40] }));
    const lava = new THREE.Mesh(new THREE.CircleGeometry(300, 40), new THREE.MeshBasicMaterial({ map: speckleTexture('#ff6b00', ['#ffd43b', '#ff922b', '#e03131'], 30) }));
    lava.rotation.x = -Math.PI / 2; lava.position.y = -4; g.add(lava);
    this.lava = lava;
    scatter(g, volcanoRock, 40, 30, 120, { yMin: -4, yMax: -3, scaleMin: 1.5, scaleMax: 4 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.5;
      const v = mesh(new THREE.CylinderGeometry(8, 30, 50, 10), 0x3b2f2f, { cast: false });
      v.position.set(Math.cos(a) * 170, 21, Math.sin(a) * 170); g.add(v);
      const glow = mesh(new THREE.CylinderGeometry(7, 7, 1, 10), 0xff6b00, { cast: false, opts: { emissive: 0xff4400, emissiveIntensity: 1 } });
      glow.position.set(Math.cos(a) * 170, 46.2, Math.sin(a) * 170); g.add(glow);
    }
    const pil = mesh(new THREE.CylinderGeometry(this.pillar, this.pillar + 0.4, 3, 16), 0xffa94d, { outline: 1.05 });
    pil.position.y = 1.5; g.add(pil);
    const cap = mesh(new THREE.SphereGeometry(this.pillar * 0.9, 16, 10), 0xff6b6b, { outline: 1.05 });
    cap.position.y = 3; g.add(cap);
    this.addBeam(0, 1.0);
  }
  addBeam(angle, speed) {
    const len = this.r - this.pillar;
    const geo = new THREE.CylinderGeometry(0.35, 0.35, len, 10);
    geo.rotateZ(Math.PI / 2); geo.translate(this.pillar + len / 2, 0, 0);
    const stripes = patternTexture((c, s) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ffd43b' : '#212529'; c.fillRect(0, (i * s) / 8, s, s / 8); } });
    stripes.repeat.set(1, 6);
    const m = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ map: stripes }));
    m.castShadow = true;
    withOutline(m, 1.12);
    const piv = new THREE.Group(); piv.position.y = 0.55; piv.add(m);
    this.root.add(piv);
    this.beams.push({ angle, speed, piv });
  }
  spawn(karts) { ringSpawns(karts, this.r * 0.6); }
  applyBounds(k) { circleWall(k, this.r, this.pillar); }
  hitKart(k, dirX, dirZ, power, stunT) {
    if ((this.immune.get(k) || 0) > 0) return;
    if (k.shield > 0) { k.shield = 0; this.immune.set(k, 1); sfx.bump(); return; }
    k.vel.x += dirX * power; k.vel.z += dirZ * power;
    k.vy = 5; k.grounded = false;
    k.setStun(stunT);
    this.immune.set(k, stunT + 1);
    this.hits.set(k, (this.hits.get(k) || 0) + 1);
    this.game.particles.emit(k.pos.x, 1, k.pos.z, 0xff922b, 18, 8);
    sfx.hit();
  }
  update(dt, karts, t) {
    this.time += dt;
    if (this.time > 15 && this.beams.length === 1) { this.addBeam(this.beams[0].angle + Math.PI, 1.0); this.game.toast('A second beam!', '#ffa94d'); }
    if (this.time > 30 && this.beams.length === 2) { this.beams.forEach((b) => (b.speed *= -1)); this.game.toast('Reverse!', '#ffa94d'); this.beams.push(null); }
    const ramp = 1 + this.time / 30;
    for (const b of this.beams) {
      if (!b) continue;
      b.angle += b.speed * ramp * dt;
      b.piv.rotation.y = -b.angle;
    }
    for (const [k, v] of this.immune) this.immune.set(k, v - dt);
    for (const k of karts) {
      const d = Math.hypot(k.pos.x, k.pos.z);
      const ka = Math.atan2(k.pos.z, k.pos.x);
      for (const b of this.beams) {
        if (!b) continue;
        const da = wrapAngle(ka - b.angle);
        if (Math.abs(da) * d < 0.75 * k.scale + 0.35 && k.y < 0.8 * k.scale) {
          const sgn = Math.sign(b.speed);
          // knock tangentially in the beam's direction of travel
          this.hitKart(k, -Math.sin(ka) * sgn, Math.cos(ka) * sgn, 14, 1.2);
        }
      }
      if (k.stun <= 0) this.add(k, dt);
    }
    // falling rocks
    this.bombTimer -= dt;
    if (this.bombTimer <= 0) {
      this.bombTimer = Math.max(0.5, 1.6 - this.time / 40);
      const target = karts[Math.floor(Math.random() * karts.length)];
      let x = target.pos.x + target.vel.x * 0.9 + rand(-3, 3), z = target.pos.z + target.vel.z * 0.9 + rand(-3, 3);
      const d = Math.hypot(x, z);
      if (d > this.r - 2) { x *= (this.r - 2) / d; z *= (this.r - 2) / d; }
      if (d < this.pillar + 2) { x += 4; }
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 3.2, 32), new THREE.MeshBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.5, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.07, z); this.root.add(ring);
      const rockM = mesh(new THREE.DodecahedronGeometry(1.4, 0), 0x495057, { outline: 1.1 });
      rockM.position.set(x, 30, z); this.root.add(rockM);
      this.bombs.push({ x, z, t: 1.3, ring, rock: rockM });
    }
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.t -= dt;
      b.ring.scale.setScalar(1 - Math.max(0, b.t) / 1.3 * 0.7);
      b.rock.position.y = Math.max(0, b.t) / 1.3 * 30 + 1;
      b.rock.rotation.x += dt * 5;
      if (b.t <= 0) {
        this.game.particles.emit(b.x, 1, b.z, 0xff922b, 30, 10, 8);
        sfx.shock();
        for (const k of karts) {
          const dx = k.pos.x - b.x, dz = k.pos.z - b.z, dd = Math.hypot(dx, dz);
          if (dd < 3.2 + KART_RADIUS * k.scale * 0.5 && k.y < 2) this.hitKart(k, dx / (dd || 1), dz / (dd || 1), 16, 1.4);
        }
        this.root.remove(b.ring); this.root.remove(b.rock);
        this.bombs.splice(i, 1);
      }
    }
  }
  hudText(k) { return `⭐ ${Math.floor(this.score(k) * 10)}  💥${this.hits.get(k) || 0}`; }
  botTarget(k) {
    const m = k.botMemo;
    // dodge a rock about to land
    for (const b of this.bombs) {
      const dx = k.pos.x - b.x, dz = k.pos.z - b.z, dd = Math.hypot(dx, dz);
      if (dd < 5) return { x: k.pos.x + (dx / (dd || 1)) * 8, z: k.pos.z + (dz / (dd || 1)) * 8 };
    }
    if (!m.wander || Math.random() < 0.01) { const a = Math.random() * Math.PI * 2, r = rand(8, this.r - 4); m.wander = { x: Math.cos(a) * r, z: Math.sin(a) * r }; }
    // hop when a beam is about to sweep through
    let jump = false;
    const d = Math.hypot(k.pos.x, k.pos.z), ka = Math.atan2(k.pos.z, k.pos.x);
    for (const b of this.beams) {
      if (!b) continue;
      const ahead = wrapAngle(ka - b.angle) * Math.sign(b.speed);
      const dist = ahead * d;
      if (dist > 0 && dist < 2.2 + Math.abs(b.speed) * (1 + this.time / 30) * d * 0.12) {
        if (m.beamDecision === undefined) m.beamDecision = Math.random() < this.game.botSkill;
        jump = m.beamDecision;
      } else if (dist < 0 || dist > 6) m.beamDecision = undefined;
    }
    return { ...m.wander, jump };
  }
}

export const MODES = [RaceMode, CoinMode, PaintMode, HillMode, SumoMode, HazardMode];

// =====================================================================
// Online sync: the host runs the real game and sends each mode's state.
// Clients only rebuild the visuals from it.
// =====================================================================
const noop = () => {};
Object.assign(Mode.prototype, {
  netState() { return {}; },
  applyNet() {},
  netItems() { return this.items ? this.items.boxes.map((b) => (b.timer > 0 ? 1 : 0)) : null; },
  applyItems(ib) { if (ib && this.items) ib.forEach((v, i) => { if (this.items.boxes[i]) this.items.boxes[i].timer = v ? 99 : 0; }); },
  clientUpdate(dt, t) { if (this.items) this.items.update(dt, [], t, noop); },
});

Object.assign(CoinMode.prototype, {
  netState() { return { coins: this.coins.map((c) => [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2), c.value]) }; },
  applyNet(s) {
    while (this.coins.length > s.coins.length) this.root.remove(this.coins.pop().mesh);
    s.coins.forEach(([x, y, z, v], i) => {
      let c = this.coins[i];
      if (!c || c.value !== v) {
        if (c) this.root.remove(c.mesh);
        this.spawnCoin(x, z, v);
        c = this.coins.pop();
        this.coins[i] = c;
      }
      c.x = x; c.y = y; c.z = z;
    });
  },
  clientUpdate(dt, t) {
    this.coins.forEach((c, ci) => { c.mesh.position.set(c.x, c.y + Math.sin(t * 3 + ci) * 0.15, c.z); c.mesh.rotation.y += dt * 3; });
    Mode.prototype.clientUpdate.call(this, dt, t);
  },
});

Object.assign(PaintMode.prototype, {
  netState() { let s = ''; for (let i = 0; i < this.owner.length; i++) s += String.fromCharCode(66 + this.owner[i]); return { own: s }; },
  applyNet(s) {
    const c = new THREE.Color();
    let changed = false;
    for (let i = 0; i < this.owner.length; i++) {
      const o = s.own.charCodeAt(i) - 66;
      if (o === this.owner[i]) continue;
      this.owner[i] = o; changed = true;
      const k = this.game.karts.find((kk) => kk.idx === o);
      const gx = i % this.n, gz = Math.floor(i / this.n);
      this.tiles.setColorAt(i, k ? c.set(k.color) : c.set((gx + gz) % 2 ? 0xfff5fb : 0xf3e8ff));
    }
    if (changed) this.tiles.instanceColor.needsUpdate = true;
  },
});

Object.assign(HillMode.prototype, {
  netState() { return { z: [+this.zone.x.toFixed(2), +this.zone.z.toFixed(2)], h: this.holder ? this.holder.idx : -1, c: this.contested ? 1 : 0, m: +this.moveTimer.toFixed(2) }; },
  applyNet(s) {
    this.zone = { x: s.z[0], z: s.z[1] };
    this.holder = this.game.karts.find((k) => k.idx === s.h) || null;
    this.contested = !!s.c; this.moveTimer = s.m;
  },
  clientUpdate(dt, t) {
    this.zoneGroup.position.set(this.zone.x, 0, this.zone.z);
    const col = this.holder ? this.holder.color : this.contested ? 0xffffff : 0xffd43b;
    this.zoneDisc.material.color.set(col); this.zoneWall.material.color.set(col);
    this.zoneDisc.material.opacity = this.moveTimer < 2 && Math.floor(t * 8) % 2 === 0 ? 0.1 : 0.4;
    this.zoneWall.rotation.y += dt;
    Mode.prototype.clientUpdate.call(this, dt, t);
  },
});

Object.assign(SumoMode.prototype, {
  netState() { return { r: +this.r.toFixed(2), bx: this.items.boxes.map((b) => [+b.x.toFixed(2), +b.z.toFixed(2)]) }; },
  applyNet(s) {
    this.r = s.r;
    const sc = this.r / this.r0; this.platform.scale.set(sc, 1, sc);
    s.bx.forEach(([x, z], i) => { const b = this.items.boxes[i]; b.x = x; b.z = z; b.mesh.position.x = x; b.mesh.position.z = z; });
  },
});

Object.assign(HazardMode.prototype, {
  netState() { return { b: this.beams.map((b) => (b ? [+b.angle.toFixed(3)] : null)), bo: this.bombs.map((b) => [+b.x.toFixed(2), +b.z.toFixed(2), +b.t.toFixed(2)]) }; },
  applyNet(s) {
    s.b.forEach((b, i) => {
      if (!b) { if (this.beams.length <= i) this.beams.push(null); return; }
      if (!this.beams[i]) this.addBeam(b[0], 1);
      this.beams[i].angle = b[0];
    });
    while (this.bombs.length > s.bo.length) { const b = this.bombs.pop(); this.root.remove(b.ring); this.root.remove(b.rock); }
    s.bo.forEach(([x, z, tt], i) => {
      let b = this.bombs[i];
      if (!b || b.x !== x || b.z !== z) {
        if (b) { this.root.remove(b.ring); this.root.remove(b.rock); }
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 3.2, 32), new THREE.MeshBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.5, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.07, z); this.root.add(ring);
        const rockM = mesh(new THREE.DodecahedronGeometry(1.4, 0), 0x495057, { outline: 1.1 });
        rockM.position.set(x, 30, z); this.root.add(rockM);
        b = this.bombs[i] = { x, z, t: tt, ring, rock: rockM };
      }
      b.t = tt;
    });
  },
  clientUpdate(dt) {
    for (const b of this.beams) if (b) b.piv.rotation.y = -b.angle;
    for (const b of this.bombs) {
      b.ring.scale.setScalar(1 - Math.max(0, b.t) / 1.3 * 0.7);
      b.rock.position.y = Math.max(0, b.t) / 1.3 * 30 + 1;
      b.rock.rotation.x += dt * 5;
    }
  },
});
