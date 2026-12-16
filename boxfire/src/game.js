// Match rules, damage, scoring, catch-up boosts, pickups and respawns.
// The host's copy of the game is the "real" one; guests mirror it.
import { CELL, rayMap, canSee, groundAt } from './maps.js';
import { newBody, stepBody, eyeHeight, R } from './physics.js';
import { WEAPONS, LADDER, falloff } from './weapons.js';
import { thinkBot, newBrain } from './bots.js';

export const MODES = {
  frenzy: { name: 'Frenzy', blurb: 'Everyone for themselves. First to the kill target wins.', goal: 25 },
  ladder: { name: 'Weapon Ladder', blurb: 'Every 2 kills swaps your gun. First through all 5 wins.', goal: LADDER.length * 2 },
  hill: { name: 'Hill Hold', blurb: 'Stand in the zone alone to score. It moves every 40s.', goal: 75 },
  squad: { name: 'Squad Clash', blurb: 'Two teams. Humans team up by default.', goal: 30, teams: true },
};

export const PLAYER_COLORS = ['#ffcc33', '#33d1ff', '#ff5d8f', '#7dff6a', '#b28dff', '#ff8a3d', '#4df0d0', '#ff4d5e', '#f6f6f6', '#3d8bff'];
export const TEAM_COLORS = ['#3d8bff', '#ff4d5e'];
export const TEAM_NAMES = ['Blue', 'Red'];
const BOT_NAMES = ['Pixel', 'Mochi', 'Turbo', 'Nugget', 'Biscuit', 'Zappy', 'Waffles', 'Gizmo', 'Noodle', 'Sprocket', 'Pebble', 'Jinx'];

const RESPAWN = 3.0, REGEN_DELAY = 4.5, REGEN_RATE = 18;
const PICKUP_RESPAWN = { health: 14, overdrive: 35 };

export class Game {
  constructor(map, settings, { authority = true, onEvent = () => {} } = {}) {
    this.map = map;
    this.s = settings; // { mode, bots, difficulty, sameTeam, goalScale, loadout }
    this.mode = MODES[settings.mode];
    this.goal = Math.round(this.mode.goal * (settings.goalScale || 1));
    this.authority = authority;
    this.onEvent = onEvent;
    this.players = [];
    this.time = 0;
    this.timeLimit = settings.timeLimit || 480;
    this.over = false;
    this.teamScore = [0, 0];
    this.pickups = map.pickups.map((p) => ({ ...p, up: true, t: 0 }));
    this.hillIdx = 0; this.hillT = 40; this.hillOwner = null;
    this.events = [];
    this.nextId = 1;
    this.countdown = 3;
  }

  emit(e) { this.events.push(e); this.onEvent(e); }

  addPlayer({ id, name, kind, loadout, team }) {
    const p = {
      id: id ?? this.nextId++, name, kind, alive: false, hp: 100,
      body: newBody(0, 0, 0), x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, crouch: false,
      loadout: loadout || 'rifle', weapon: loadout || 'rifle', ammo: 0, reloadT: 0, fireCd: 0, triggerWas: false,
      score: 0, kills: 0, deaths: 0, streak: 0, rung: 0, rungKills: 0, hillPts: 0,
      respawnT: 0.5, overdriveT: 0, lastHurtT: -99, tier: 0, leader: false,
      color: '#fff', team: team ?? -1, lastAttacker: null, spawnShield: 0,
    };
    if (typeof p.id === 'number' && p.id >= this.nextId) this.nextId = p.id + 1;
    if (kind === 'bot') p.brain = newBrain(this.s.difficulty);
    this.players.push(p);
    this.assignColors();
    return p;
  }

  removePlayer(id) {
    this.players = this.players.filter((p) => p.id !== id);
    this.assignColors();
  }

  fillBots(total) {
    const humans = this.players.filter((p) => p.kind !== 'bot').length;
    let want = Math.max(0, Math.min(10, total) - humans);
    const bots = this.players.filter((p) => p.kind === 'bot');
    while (bots.length > want) { const b = bots.pop(); this.removePlayer(b.id); }
    let k = bots.length;
    const LO = ['rifle', 'smg', 'scatter', 'rail', 'cannon', 'rifle', 'smg', 'rifle', 'scatter', 'cannon'];
    while (k < want) {
      const used = new Set(this.players.map((p) => p.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot' + k;
      this.addPlayer({ name, kind: 'bot', loadout: LO[k % LO.length] });
      k++;
    }
    this.balanceTeams();
  }

  balanceTeams() {
    if (!this.mode.teams) { this.players.forEach((p) => { p.team = -1; }); this.assignColors(); return; }
    const humans = this.players.filter((p) => p.kind !== 'bot');
    const bots = this.players.filter((p) => p.kind === 'bot');
    const count = [0, 0];
    humans.forEach((p, i) => { p.team = this.s.sameTeam ? 0 : i % 2; count[p.team]++; });
    bots.forEach((p) => { p.team = count[0] <= count[1] ? 0 : 1; count[p.team]++; });
    this.assignColors();
  }

  assignColors() {
    let k = 0;
    for (const p of this.players) p.color = this.mode.teams && p.team >= 0 ? TEAM_COLORS[p.team] : PLAYER_COLORS[k++ % PLAYER_COLORS.length];
  }

  enemies(a, b) { return a !== b && (!this.mode.teams || a.team !== b.team); }
  byId(id) { return this.players.find((p) => p.id === id); }

  // --------------------------------------------------------------- spawning
  spawnPoint(p) {
    const sp = this.map.spawns;
    let best = null, bestScore = -Infinity;
    for (let k = 0; k < 24; k++) {
      const c = sp[(Math.random() * sp.length) | 0];
      let minD = 999, seen = 0;
      for (const o of this.players) {
        if (!o.alive || o === p) continue;
        const d = Math.hypot(o.x - c.x, o.z - c.z);
        if (this.enemies(p, o)) { minD = Math.min(minD, d); if (d < 40 && canSee(this.map, { x: c.x, y: c.y + 1.6, z: c.z }, { x: o.x, y: o.y + 1.6, z: o.z })) seen++; }
        else if (this.mode.teams) minD = Math.min(minD, d + 15); // near teammates is good
      }
      const score = Math.min(minD, 40) - seen * 25 + Math.random() * 4;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best || sp[0];
  }

  respawn(p) {
    const c = this.spawnPoint(p);
    p.body = newBody(c.x, c.y, c.z);
    p.x = c.x; p.y = c.y; p.z = c.z;
    // face the middle of the arena
    p.yaw = Math.atan2(-(this.map.width / 2 - c.x), -(this.map.depth / 2 - c.z));
    p.pitch = 0;
    p.alive = true; p.hp = 100; p.spawnShield = 1.2;
    p.weapon = this.s.mode === 'ladder' ? LADDER[Math.min(p.rung, LADDER.length - 1)] : p.loadout;
    p.ammo = WEAPONS[p.weapon].mag; p.reloadT = 0; p.fireCd = 0.2;
    if (p.brain) p.brain.reset = true;
    this.emit({ e: 'spawn', id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, w: p.weapon });
  }

  // --------------------------------------------------------------- per frame (host)
  update(dt, localInputs) {
    this.time += dt;
    if (this.countdown > 0) this.countdown -= dt;
    this.updateTiers();
    for (const p of this.players) {
      p.fireCd = Math.max(0, p.fireCd - dt);
      p.spawnShield = Math.max(0, p.spawnShield - dt);
      p.overdriveT = Math.max(0, p.overdriveT - dt);
      if (!p.alive) {
        if (this.authority && !this.over) {
          p.respawnT -= dt;
          if (p.respawnT <= 0) this.respawn(p);
        }
        continue;
      }
      if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) p.ammo = WEAPONS[p.weapon].mag; }
      if (this.authority && this.time - p.lastHurtT > REGEN_DELAY && p.hp < 100) p.hp = Math.min(100, p.hp + REGEN_RATE * dt);
      if (p.kind === 'bot' && this.authority) {
        const inp = this.countdown > 0 || this.over ? { wishX: 0, wishZ: 0 } : thinkBot(this, p, dt);
        this.movePlayer(p, inp, dt);
        if (inp.fire && this.countdown <= 0) this.tryFire(p, true, inp.aimErr || 0);
        if (inp.reload) this.startReload(p);
      } else if (p.kind === 'local' && localInputs) {
        // local human is moved by main.js (so the camera is perfectly smooth)
      }
    }
    if (this.authority) {
      this.updatePickups(dt);
      this.updateMode(dt);
    }
  }

  movePlayer(p, inp, dt) {
    const w = WEAPONS[p.weapon];
    const mul = w.speed * (1 + 0.05 * p.tier) * (p.overdriveT > 0 ? 1.15 : 1) * (this.countdown > 0 ? 0 : 1);
    const ev = stepBody(this.map, p.body, inp, dt, mul);
    // players are solid to each other (gentle push apart)
    for (const o of this.players) {
      if (o === p || !o.alive) continue;
      const dx = p.body.x - o.x, dz = p.body.z - o.z, d = Math.hypot(dx, dz);
      if (d < 0.75 && Math.abs(p.body.y - o.y) < 1.7 && d > 0.001) {
        const push = (0.75 - d) * 0.5;
        const nx = p.body.x + (dx / d) * push, nz = p.body.z + (dz / d) * push;
        if (groundAt(this.map, nx, nz, R) <= p.body.y + 0.05) { p.body.x = nx; p.body.z = nz; }
      }
    }
    p.x = p.body.x; p.y = p.body.y; p.z = p.body.z; p.vx = p.body.vx; p.vz = p.body.vz;
    p.crouch = p.body.crouch;
    if (inp.yaw !== undefined) { p.yaw = inp.yaw; p.pitch = inp.pitch; }
    if (p.y < -20) this.killed(p, null, false);
    for (const e of ev) if (e === 'pad' || e === 'jump') this.emit({ e: 'move', id: p.id, k: e });
    return ev;
  }

  startReload(p) {
    const w = WEAPONS[p.weapon];
    if (p.reloadT > 0 || p.ammo >= w.mag) return false;
    p.reloadT = w.reload;
    this.emit({ e: 'reload', id: p.id });
    return true;
  }

  // spread in radians for the current state
  spreadOf(p, scoped) {
    const w = WEAPONS[p.weapon];
    const sp = Math.hypot(p.body.vx, p.body.vz);
    let s = w.spread + w.moveSpread * Math.min(1, sp / 7);
    if (!p.body.grounded) s += 0.035;
    if (w.scope && !scoped) s += w.hipSpread;
    if (p.crouch && p.body.grounded) s *= 0.6;
    return s;
  }

  // returns true if a shot happened. aimErr lets bots be imperfect
  tryFire(p, trigger, aimErr = 0, scoped = false) {
    const w = WEAPONS[p.weapon];
    const edge = trigger && !p.triggerWas;
    p.triggerWas = trigger;
    if (!trigger || !p.alive || p.fireCd > 0 || p.reloadT > 0) return null;
    if (!w.auto && !edge && p.kind !== 'bot') return null;
    if (p.ammo <= 0) { this.startReload(p); return null; }
    p.ammo--; p.fireCd = 1 / w.rate;
    const shot = this.traceShot(p, this.spreadOf(p, scoped) + aimErr);
    if (this.authority) this.applyShot(p, shot);
    if (p.ammo <= 0) this.startReload(p);
    return shot;
  }

  // raycast every pellet against the map and the other players
  traceShot(p, spread) {
    const w = WEAPONS[p.weapon];
    const ex = p.x, ey = p.y + eyeHeight(p.body), ez = p.z;
    const out = { from: [ex, ey, ez], to: [], hits: [], w: p.weapon };
    const cy = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cy, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cy;
    // right / up vectors for spread
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const ux = Math.sin(p.yaw) * Math.sin(p.pitch), uy = cy, uz = Math.cos(p.yaw) * Math.sin(p.pitch);
    for (let k = 0; k < w.pellets; k++) {
      let a = Math.random() * Math.PI * 2, m = spread * Math.sqrt(Math.random());
      if (w.pellets > 1) { // shotgun: even ring pattern plus jitter so it's predictable
        const ring = k === 0 ? 0 : (k < 5 ? 0.5 : 1);
        a = (k / (w.pellets - 1)) * Math.PI * 2 * 2 + Math.random() * 0.3; m = spread * ring + spread * 0.15 * Math.random();
      }
      const ox = Math.cos(a) * m, oy = Math.sin(a) * m;
      let dx = fx + rx * ox + ux * oy, dy = fy + uy * oy, dz = fz + rz * ox + uz * oy;
      const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      const wall = rayMap(this.map, ex, ey, ez, dx, dy, dz, w.range);
      let best = wall.d, hit = null, head = false;
      for (const o of this.players) {
        if (o === p || !o.alive || !this.enemies(p, o) && this.mode.teams) continue;
        const k2 = o.crouch ? 0.62 : 1;
        const bodyTop = o.y + 1.42 * k2;
        const tb = rayBox(ex, ey, ez, dx, dy, dz, o.x - 0.4, o.y, o.z - 0.4, o.x + 0.4, bodyTop, o.z + 0.4);
        const th = rayBox(ex, ey, ez, dx, dy, dz, o.x - 0.3, bodyTop, o.z - 0.3, o.x + 0.3, bodyTop + 0.52, o.z + 0.3);
        if (th !== null && th < best) { best = th; hit = o; head = true; }
        if (tb !== null && tb < best) { best = tb; hit = o; head = false; }
      }
      out.to.push([ex + dx * best, ey + dy * best, ez + dz * best, hit ? 1 : wall.n ? 2 : 0]);
      if (hit) out.hits.push({ id: hit.id, head, dist: best });
    }
    return out;
  }

  // turn hits into damage (host only)
  applyShot(p, shot) {
    const w = WEAPONS[shot.w] || WEAPONS[p.weapon];
    this.emit({ e: 'shot', id: p.id, from: shot.from, to: shot.to, w: shot.w });
    // sound of gunfire lets bots know where you are
    for (const o of this.players) if (o.brain && o !== p) o.brain.heard(p, this.time);
    const per = new Map();
    for (const h of shot.hits) {
      const v = this.byId(h.id);
      if (!v || !v.alive) continue;
      let d = w.dmg * falloff(w, h.dist) * (h.head ? w.head : 1);
      const cur = per.get(v) || { dmg: 0, head: false };
      cur.dmg += d; cur.head = cur.head || h.head;
      per.set(v, cur);
    }
    for (const [v, { dmg, head }] of per) this.damage(p, v, dmg, head);
  }

  damage(att, vic, dmg, head) {
    if (!vic.alive || this.over || this.countdown > 0) return;
    if (vic.spawnShield > 0) dmg *= 0.25;
    dmg *= 1 + 0.15 * att.tier;                // underdogs hit harder
    if (att.overdriveT > 0) dmg *= 1.25;
    dmg = Math.round(dmg);
    vic.hp -= dmg; vic.lastHurtT = this.time; vic.lastAttacker = att.id;
    if (vic.brain) vic.brain.hurtBy(att, this.time);
    this.emit({ e: 'hit', att: att.id, vic: vic.id, dmg, head, x: vic.x, y: vic.y + 1.2, z: vic.z });
    if (vic.hp <= 0) this.killed(vic, att, head);
  }

  killed(vic, att, head) {
    if (!vic.alive) return;
    vic.alive = false; vic.hp = 0; vic.deaths++; vic.streak = 0;
    vic.respawnT = Math.max(1.4, RESPAWN - 0.6 * vic.tier);
    let bounty = false;
    if (att && att !== vic) {
      att.kills++; att.streak++;
      bounty = vic.leader && this.s.mode === 'frenzy';
      if (this.s.mode === 'frenzy') att.score += bounty ? 2 : 1;
      if (this.s.mode === 'squad') { att.score++; if (att.team >= 0) this.teamScore[att.team]++; }
      if (this.s.mode === 'ladder') {
        att.rungKills++;
        if (att.rungKills >= 2) {
          att.rungKills = 0; att.rung++;
          if (att.rung < LADDER.length) { att.weapon = LADDER[att.rung]; att.ammo = WEAPONS[att.weapon].mag; att.reloadT = 0; this.emit({ e: 'rung', id: att.id, w: att.weapon }); }
        }
        att.score = att.rung * 2 + att.rungKills;
      }
      if (this.s.mode === 'hill') att.score = Math.floor(att.hillPts);
    }
    this.emit({ e: 'kill', att: att ? att.id : null, vic: vic.id, head, w: att ? att.weapon : null, bounty, streak: att ? att.streak : 0, x: vic.x, y: vic.y, z: vic.z });
  }

  // catch-up: work out who's behind and by how much
  updateTiers() {
    const scoreOf = (p) => this.mode.teams ? this.teamScore[p.team] || 0 : p.score;
    const unit = this.s.mode === 'hill' ? 15 : this.s.mode === 'ladder' ? 2 : 3;
    let top = 0;
    for (const p of this.players) top = Math.max(top, scoreOf(p));
    const sorted = [...this.players].sort((a, b) => scoreOf(b) - scoreOf(a));
    for (const p of this.players) {
      const gap = top - scoreOf(p);
      p.tier = Math.min(2, Math.floor(gap / unit));
      p.leader = !this.mode.teams && p === sorted[0] && scoreOf(p) > 0 && (sorted.length < 2 || scoreOf(p) - scoreOf(sorted[1]) >= Math.max(2, unit * 0.67));
    }
  }

  updatePickups(dt) {
    this.pickups.forEach((pk, i) => {
      if (!pk.up) { pk.t -= dt; if (pk.t <= 0) { pk.up = true; this.emit({ e: 'pick', i, up: true }); } return; }
      for (const p of this.players) {
        if (!p.alive) continue;
        if (Math.hypot(p.x - pk.x, p.z - pk.z) < 1.3 && Math.abs(p.y - pk.y) < 1.8) {
          if (pk.type === 'health' && p.hp >= 100) continue;
          if (pk.type === 'health') p.hp = Math.min(100, p.hp + 60);
          else { p.overdriveT = 12; p.hp = 100; }
          pk.up = false; pk.t = PICKUP_RESPAWN[pk.type];
          this.emit({ e: 'pick', i, up: false, id: p.id, type: pk.type });
          break;
        }
      }
    });
  }

  currentHill() { return this.s.mode === 'hill' ? this.map.hills[this.hillIdx % this.map.hills.length] : null; }

  updateMode(dt) {
    if (this.over || this.countdown > 0) return;
    if (this.s.mode === 'hill') {
      this.hillT -= dt;
      if (this.hillT <= 0) {
        this.hillT = 40;
        this.hillIdx = (this.hillIdx + 1 + Math.floor(Math.random() * (this.map.hills.length - 1))) % this.map.hills.length;
        this.emit({ e: 'msg', text: 'The hill moved!' });
      }
      const h = this.currentHill();
      const inside = this.players.filter((p) => p.alive && Math.hypot(p.x - h.x, p.z - h.z) < h.r && p.y > h.y - 1 && p.y < h.y + 5);
      this.hillOwner = inside.length === 1 ? inside[0].id : inside.length > 1 ? -1 : null;
      if (inside.length === 1) {
        const p = inside[0];
        p.hillPts += dt * 4 * (1 + 0.25 * p.tier);
        p.score = Math.floor(p.hillPts);
      }
    }
    // winner?
    let winner = null;
    if (this.mode.teams) {
      const t = this.teamScore.findIndex((s) => s >= this.goal);
      if (t >= 0) winner = { team: t };
    } else {
      const p = this.players.find((q) => q.score >= this.goal);
      if (p) winner = { id: p.id };
    }
    if (!winner && this.time > this.timeLimit) {
      if (this.mode.teams) winner = { team: this.teamScore[0] >= this.teamScore[1] ? 0 : 1 };
      else { const top = [...this.players].sort((a, b) => b.score - a.score)[0]; winner = { id: top && top.id }; }
    }
    if (winner) {
      this.over = true;
      this.emit({ e: 'end', ...winner });
    }
  }

  // --------------------------------------------------------------- network
  snapshot() {
    const r = (v) => Math.round(v * 100) / 100;
    return {
      t: 'snap',
      time: r(this.time), cd: r(this.countdown), over: this.over,
      hill: this.hillIdx, hillT: r(this.hillT), owner: this.hillOwner, ts: this.teamScore,
      pk: this.pickups.map((p) => (p.up ? 1 : 0)),
      p: this.players.map((p) => ({
        id: p.id, n: p.name, k: p.kind === 'bot' ? 'b' : 'h', c: p.color, tm: p.team,
        x: r(p.x), y: r(p.y), z: r(p.z), vx: r(p.vx || 0), vz: r(p.vz || 0), yw: r(p.yaw), pt: r(p.pitch),
        a: p.alive ? 1 : 0, cr: p.crouch ? 1 : 0, hp: Math.ceil(p.hp), w: p.weapon, am: p.ammo,
        s: p.score, ki: p.kills, de: p.deaths, ti: p.tier, l: p.leader ? 1 : 0, od: p.overdriveT > 0 ? 1 : 0,
        rs: r(p.respawnT), rg: p.rung, rk: p.rungKills,
      })),
    };
  }
}

// slab test: distance along the ray to the box, or null
function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let tmin = 0, tmax = 1e9;
  for (const [o, d, a, b] of [[ox, dx, x0, x1], [oy, dy, y0, y1], [oz, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-8) { if (o < a || o > b) return null; continue; }
    let t1 = (a - o) / d, t2 = (b - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}

export { R, CELL };
