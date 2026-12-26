// Shardfall rules engine. Pure logic, no three.js: the host runs this and sends snapshots to guests.
import { HEROES, RULES, MODES, MAPS, BALL } from './data.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hypot = Math.hypot;
let NEXT_ID = 1;
const nid = () => NEXT_ID++;

export const MOVE_BLOCK = new Set(['#', 'X', '~', 'C']);
export const SHOT_BLOCK = new Set(['#', 'X', 'C']);

export class Grid {
  constructor(map) {
    this.w = map.w; this.h = map.h;
    this.t = map.rows.join('').split('');
    this.crateHp = new Map();
    for (let i = 0; i < this.t.length; i++) if (this.t[i] === 'C') this.crateHp.set(i, 3600);
    this.version = 0;
  }
  at(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return 'X';
    return this.t[j * this.w + i];
  }
  tile(i, j) { return (i < 0 || j < 0 || i >= this.w || j >= this.h) ? 'X' : this.t[j * this.w + i]; }
  set(i, j, c) { this.t[j * this.w + i] = c; this.version++; }
  moveBlocked(i, j) { return MOVE_BLOCK.has(this.tile(i, j)); }
  shotBlocked(i, j) { return SHOT_BLOCK.has(this.tile(i, j)); }
  // Line of sight for straight shots (water and bushes don't block).
  los(x0, y0, x1, y1) {
    const d = hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 0.25);
    for (let k = 1; k < n; k++) {
      const f = k / n;
      if (SHOT_BLOCK.has(this.at(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f))) return false;
    }
    return true;
  }
  // Is a straight path walkable for a body of radius r (used by bots to smooth paths)?
  walkLine(x0, y0, x1, y1, r = 0.38) {
    const d = hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 0.25);
    const nx = d ? -(y1 - y0) / d * r : 0, ny = d ? (x1 - x0) / d * r : 0;
    for (let k = 0; k <= n; k++) {
      const f = k / Math.max(1, n), x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f;
      if (MOVE_BLOCK.has(this.at(x + nx, y + ny)) || MOVE_BLOCK.has(this.at(x - nx, y - ny)) || MOVE_BLOCK.has(this.at(x, y))) return false;
    }
    return true;
  }
  // Move a circle with collision against blocked tiles. Returns {x,y,hit}.
  move(x, y, dx, dy, r, blockFn) {
    const blocked = blockFn || ((i, j) => this.moveBlocked(i, j));
    let hit = false;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.2));
    for (let s = 0; s < steps; s++) {
      x += dx / steps; let res = this.resolve(x, y, r, blocked); if (res.hit) hit = true; x = res.x; y = res.y;
      y += dy / steps; res = this.resolve(x, y, r, blocked); if (res.hit) hit = true; x = res.x; y = res.y;
    }
    return { x, y, hit };
  }
  resolve(x, y, r, blocked) {
    let hit = false;
    const i0 = Math.floor(x - r), i1 = Math.floor(x + r), j0 = Math.floor(y - r), j1 = Math.floor(y + r);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!blocked(i, j)) continue;
      const cx = clamp(x, i, i + 1), cy = clamp(y, j, j + 1);
      let ddx = x - cx, ddy = y - cy; const d = hypot(ddx, ddy);
      if (d < r) {
        hit = true;
        if (d > 1e-6) { x = cx + ddx / d * r; y = cy + ddy / d * r; }
        else { // center inside the tile: push out along the shortest axis
          const l = x - i, rr = i + 1 - x, t = y - j, b = j + 1 - y, m = Math.min(l, rr, t, b);
          if (m === l) x = i - r; else if (m === rr) x = i + 1 + r; else if (m === t) y = j - r; else y = j + 1 + r;
        }
      }
    }
    return { x, y, hit };
  }
  nearestFree(x, y) {
    if (!this.moveBlocked(Math.floor(x), Math.floor(y))) return { x, y };
    for (let rad = 1; rad < 8; rad++) for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
      const i = Math.floor(x) + di, j = Math.floor(y) + dj;
      if (!this.moveBlocked(i, j)) return { x: i + 0.5, y: j + 0.5 };
    }
    return { x, y };
  }
}

function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }

export class Game {
  // setup: { mode, map, players: [{id,name,hero,team,human,botLevel,startSuper}], target? }
  constructor(setup) {
    this.setup = setup;
    this.mode = setup.mode;
    // monthly featured twist (shared/twist.js) "Overcharge": supers charge twice as fast, everyone starts half charged
    this.superMul = setup.twist === 'bb-overcharge' ? 2 : 1;
    this.def = MODES[setup.mode];
    this.map = MAPS[setup.map];
    this.grid = new Grid(this.map);
    this.time = 0;
    this.players = [];
    this.projectiles = [];
    this.areas = [];
    this.turrets = [];
    this.pickups = [];
    this.events = [];
    this.over = null;
    this.score = [0, 0];
    this.underdog = new Set();
    this.placements = []; // showdown: knocked-out teams in order
    this.findMarkers();
    for (const ps of setup.players) this.addPlayer(ps);
    this.initMode();
  }

  findMarkers() {
    const g = this.grid; this.spawns = { a: [], b: [], S: [] }; this.center = { x: g.w / 2, y: g.h / 2 };
    for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
      const c = g.t[j * g.w + i];
      if (c === 'a' || c === 'b' || c === 'S') { this.spawns[c].push({ x: i + 0.5, y: j + 0.5 }); g.t[j * g.w + i] = '.'; }
      if (c === 'M') { this.center = { x: i + 0.5, y: j + 0.5 }; g.t[j * g.w + i] = '.'; }
      if (c === 'K') { (this.coreSpots = this.coreSpots || [null, null])[i < g.w / 2 ? 0 : 1] = { x: i + 0.5, y: j + 0.5 }; g.t[j * g.w + i] = '.'; }
      if (c === 'G') { (this.goalTiles = this.goalTiles || [[], []])[i < g.w / 2 ? 0 : 1].push({ i, j }); g.t[j * g.w + i] = '.'; }
    }
    // goals: goal[t] is the mouth team t defends
    if (this.goalTiles) this.goals = this.goalTiles.map((l, t) => {
      const j0 = Math.min(...l.map((q) => q.j)), j1 = Math.max(...l.map((q) => q.j)) + 1, i = l[0].i;
      return { team: t, x: t === 0 ? i : i + 1, y0: j0, y1: j1, cx: i + 0.5, cy: (j0 + j1) / 2 };
    });
    // shuffle solo spawns
    const s = this.spawns.S; for (let i = s.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [s[i], s[k]] = [s[k], s[i]]; }
  }

  addPlayer(ps) {
    const h = HEROES[ps.hero];
    const p = {
      id: ps.id, name: ps.name, hero: ps.hero, team: ps.team, human: !!ps.human, botLevel: ps.botLevel || 'normal',
      skin: typeof ps.skin === 'string' && /^[a-z]{2,10}$/.test(ps.skin) ? ps.skin : 'classic',
      x: 0, y: 0, vx: 0, vy: 0, face: 0, aimA: 0, moving: false,
      maxHp: h.hp, hp: h.hp, ammo: h.attack.ammo, reloadT: 0, cdT: 0, superCharge: clamp(Math.max(ps.startSuper || 0, this.superMul > 1 ? 0.5 : 0), 0, 1),
      alive: true, respawnT: 0, dodgeCd: 0, dodgeT: 0, ddx: 0, ddy: 0, invulnT: 0, slowT: 0, revealT: 0, combatT: 9,
      kx: 0, ky: 0, dash: null, leap: null, cubes: 0, shards: 0, bounty: 2, shield: 0,
      kills: 0, deaths: 0, damage: 0, healing: 0, posSeq: 0, burst: [], attackT: 0, superT: 0, hitT: 0, inBush: false,
      lastHitBy: null, spawnIdx: 0,
    };
    this.players.push(p);
    p.maxHp = p.hp = Math.round(h.hp * this.modeMod(p).hp);
    return p;
  }

  hero(p) { return HEROES[p.hero]; }
  // Strike Ball catch-up: +5% damage, speed, toughness and super charge per goal behind (max +20%)
  ballBoost(team) { if (this.mode !== 'ball' || !this.score) return 0; const d = this.score[1 - team] - this.score[team]; return d > 0 ? Math.min(4, d) * RULES.ballUnderdogPerGoal : 0; }
  underdogMult(team) { return this.mode === 'ball' ? 1 + this.ballBoost(team) : this.underdog.has(team) ? 1 + RULES.underdogDmg : 1; }
  dmgMult(p) { return (1 + p.cubes * RULES.cubeBonus) * this.underdogMult(p.team) * this.modeMod(p).dmg; }
  // per-mode hero tuning (Strike Ball favors brawlers, so long-range heroes get a little help there)
  modeMod(p) { const t = this.def.heroMods && this.def.heroMods[p.hero]; return { hp: (t && t.hp) || 1, dmg: (t && t.dmg) || 1, spd: (t && t.spd) || 1, heal: (t && t.heal) || 1 }; }
  speedOf(p) { return this.hero(p).speed * this.modeMod(p).spd * (1 + this.ballBoost(p.team)) * (p.slowT > 0 ? 0.6 : 1); }

  initMode() {
    const m = this.mode;
    this.timeLeft = this.def.time || 0;
    if (m === 'shards') { this.mineT = 4; this.countdown = null; }
    if (m === 'zone') { this.zoneR = 2.7; this.zoneProg = [0, 0]; }
    if (m === 'knockout') { this.round = 1; this.roundWins = [0, 0]; this.roundT = 0; this.intermission = 0; }
    if (m === 'showdown') {
      const R = Math.hypot(this.grid.w, this.grid.h) / 2 + 1;
      this.storm = { r: R, r0: R, start: 22, end: 150, rEnd: 3.2, final: 200 };
    }
    if (m === 'knockout') this.storm = null;
    this.overtime = 0;
    if (m === 'ball') { this.goalPause = 0; this.resetBall(); }
    if (m === 'core') this.placeCores();
    this.placeAll();
  }

  // Core Breach: each team's core sits on open ground about a third of the way from its spawn to the middle
  placeCores() {
    this.coreShield = 4; // can't be hit for the first few seconds
    const avg = (l) => ({ x: l.reduce((a, q) => a + q.x, 0) / l.length, y: l.reduce((a, q) => a + q.y, 0) / l.length });
    [this.spawns.a, this.spawns.b].forEach((list, team) => {
      if (this.coreSpots && this.coreSpots[team]) { const hp = RULES.coreHp, c = this.coreSpots[team]; this.turrets.push({ id: nid(), core: true, owner: null, team, x: c.x, y: c.y, r: 0.85, hp, maxHp: hp, t: 1e9, fireT: 0, aim: 0, dmg: 0, rate: 0, reach: 0 }); return; }
      const sp = avg(list), want = { x: sp.x + (this.center.x - sp.x) * 0.3, y: sp.y + (this.center.y - sp.y) * 0.3 };
      let best = want, bd = 1e9;
      for (let j = 1; j < this.grid.h - 1; j++) for (let i = 1; i < this.grid.w - 1; i++) {
        let open = true; for (let dj = -1; dj <= 1 && open; dj++) for (let di = -1; di <= 1; di++) if (this.grid.tile(i + di, j + dj) !== '.') { open = false; break; }
        if (!open) continue;
        const d = hypot(i + 0.5 - want.x, j + 0.5 - want.y); if (d < bd) { bd = d; best = { x: i + 0.5, y: j + 0.5 }; }
      }
      const hp = RULES.coreHp;
      this.turrets.push({ id: nid(), core: true, owner: null, team, x: best.x, y: best.y, r: 0.85, hp, maxHp: hp, t: 1e9, fireT: 0, aim: 0, dmg: 0, rate: 0, reach: 0 });
    });
    this.score = [100, 100];
  }
  core(team) { return this.turrets.find((t) => t.core && t.team === team); }

  placeAll() {
    const teamCount = [0, 0];
    let soloIdx = 0;
    const duoSpot = new Map();
    for (const p of this.players) {
      p.alive = true; p.hp = p.maxHp; p.dash = p.leap = null; p.kx = p.ky = 0; p.respawnT = 0; p.invulnT = 1.0;
      p.ammo = this.hero(p).attack.ammo; p.burst = [];
      if (this.def.teams) {
        const list = p.team === 0 ? this.spawns.a : this.spawns.b;
        const s = list[teamCount[p.team] % list.length]; teamCount[p.team]++;
        this.setPos(p, s.x, s.y); p.face = p.team === 0 ? 0 : Math.PI;
      } else {
        // duos share a spawn region
        let s;
        if (duoSpot.has(p.team)) { const b = duoSpot.get(p.team); s = this.grid.nearestFree(b.x + 1, b.y); }
        else { s = this.spawns.S[soloIdx++ % this.spawns.S.length]; duoSpot.set(p.team, s); }
        this.setPos(p, s.x, s.y); p.face = Math.atan2(this.center.y - s.y, this.center.x - s.x);
      }
    }
  }
  setPos(p, x, y) { p.x = x; p.y = y; p.posSeq++; p.avx = p.avy = 0; }

  emit(e) { this.events.push(e); }
  enemies(a, b) { return a.team !== b.team; }

  // Can members of `team` currently see player p? (bushes hide you)
  visibleTo(team, p) {
    if (!p.alive) return false;
    if (p.team === team) return true;
    if (p.leap) return true;
    if (!p.inBush || p.revealT > 0) return true;
    for (const q of this.players) if (q.alive && q.team === team && hypot(q.x - p.x, q.y - p.y) < RULES.bushReveal) return true;
    for (const t of this.turrets) if (t.team === team && hypot(t.x - p.x, t.y - p.y) < RULES.bushReveal) return true;
    return false;
  }

  get teams() { return this.def.teams; }
  visibleToAny(p, teamSet) { for (const t of teamSet) if (this.visibleTo(t, p)) return true; return false; }

  // ---------- main tick ----------
  update(dt, inputs) {
    if (this.over) { this.time += dt; this.updateProjectiles(dt); return; }
    this.time += dt;
    if (this.mode === 'knockout' && this.intermission > 0) {
      this.intermission -= dt;
      if (this.intermission <= 0) this.startRound();
      return;
    }
    if (this.mode === 'ball' && this.goalPause > 0) {
      this.updateProjectiles(dt); this.updateBall(dt); this.goalPause -= dt;
      if (this.goalPause <= 0) this.kickoff();
      return;
    }
    for (const p of this.players) this.updatePlayer(p, dt, inputs.get(p.id));
    if (this.mode === 'core') for (const t of this.turrets) if (t.core) for (const p of this.players) {
      // cores are solid: slide players out of them
      if (!p.alive || p.leap) continue;
      const dx = p.x - t.x, dy = p.y - t.y, d = hypot(dx, dy), min = t.r + RULES.radius;
      if (d < min) { const k = (min - d) / (d || 1), r = this.grid.move(p.x, p.y, (dx || 0.01) * k, dy * k, RULES.radius); p.x = r.x; p.y = r.y; this.forcedSoft(p); }
    }
    if (this.ball) this.updateBall(dt);
    this.updateProjectiles(dt);
    this.updateAreas(dt);
    this.updateTurrets(dt);
    this.updatePickups(dt);
    this.updateStorm(dt);
    this.updateMode(dt);
  }

  updatePlayer(p, dt, inp) {
    const h = this.hero(p);
    if (!p.alive) {
      if (p.respawnT > 0) { p.respawnT -= dt; if (p.respawnT <= 0) this.respawn(p); }
      return;
    }
    inp = inp || {};
    p.combatT += dt; p.revealT -= dt; p.invulnT -= dt; p.slowT -= dt; p.dodgeCd -= dt; p.attackT -= dt; p.superT -= dt; p.hitT -= dt;
    p.cdT -= dt;
    // reload
    if (p.ammo < h.attack.ammo) { p.reloadT += dt; const rt = h.attack.reload; if (p.reloadT >= rt) { p.reloadT -= rt; p.ammo = Math.min(h.attack.ammo, p.ammo + 1); } } else p.reloadT = 0;
    // regen
    if (p.combatT > RULES.regenDelay && p.hp < p.maxHp && !this.inStorm(p)) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * RULES.regenRate * dt);

    const ox = p.x, oy = p.y;
    if (p.leap) {
      const L = p.leap; L.t += dt; const f = clamp(L.t / L.T, 0, 1);
      p.x = L.sx + (L.tx - L.sx) * f; p.y = L.sy + (L.ty - L.sy) * f; p.invulnT = Math.max(p.invulnT, 0.05);
      if (f >= 1) { p.leap = null; this.landLeap(p, L); }
    } else if (p.dash) {
      const D = p.dash; D.t -= dt;
      const step = D.speed * dt;
      // smash breakable walls in front
      const fx = p.x + D.dx * 0.7, fy = p.y + D.dy * 0.7;
      for (const [ax, ay] of [[0, 0], [-D.dy * 0.35, D.dx * 0.35], [D.dy * 0.35, -D.dx * 0.35]]) {
        const ti = Math.floor(fx + ax), tj = Math.floor(fy + ay), c = this.grid.tile(ti, tj);
        if (c === '#') this.breakTile(ti, tj); if (c === 'C') this.damageCrate(ti, tj, 99999, p);
      }
      const r = this.grid.move(p.x, p.y, D.dx * step, D.dy * step, RULES.radius);
      p.x = r.x; p.y = r.y;
      for (const q of this.players) {
        if (!q.alive || !this.enemies(p, q) || D.hit.has(q.id)) continue;
        if (hypot(q.x - p.x, q.y - p.y) < 0.95) {
          D.hit.add(q.id); this.damage(p, q, h.super.dmg * this.dmgMult(p), { sup: true });
          q.kx += D.dx * 7 + (q.x - p.x) * 2; q.ky += D.dy * 7 + (q.y - p.y) * 2; this.forced(q);
        }
      }
      this.hitTurretsNear(p, p.x, p.y, 0.95, h.super.dmg, D.hit);
      if (D.t <= 0 || (r.hit && hypot(p.x - ox, p.y - oy) < step * 0.3)) p.dash = null;
    } else {
      let mx = inp.mx || 0, my = inp.my || 0; const ml = hypot(mx, my);
      if (ml > 1) { mx /= ml; my /= ml; }
      const sp = this.speedOf(p);
      let dx = 0, dy = 0;
      if (p.dodgeT > 0) {
        p.dodgeT -= dt;
        const ds = RULES.dodgeDist / RULES.dodgeTime; dx = p.ddx * ds * dt; dy = p.ddy * ds * dt;
      } else { dx = mx * sp * dt; dy = my * sp * dt; }
      // whirlpool pull (server-driven extra motion)
      let px = 0, py = 0;
      for (const a of this.areas) if (a.kind === 'whirlpool' && a.team !== p.team) {
        const ddx = a.x - p.x, ddy = a.y - p.y, d = hypot(ddx, ddy);
        if (d < a.r && d > 0.15) { px += ddx / d * a.pull * dt; py += ddy / d * a.pull * dt; }
      }
      if (inp.ext && inp.x != null && !(p.kx || p.ky)) {
        // guest-reported position (the guest moves itself). Accept it if it's plausible.
        const ex = inp.x - p.x, ey = inp.y - p.y, ed = hypot(ex, ey);
        const lim = Math.max(sp, RULES.dodgeDist / RULES.dodgeTime) * dt * 2 + 0.3;
        if (ed <= lim && !this.grid.moveBlocked(Math.floor(inp.x), Math.floor(inp.y))) { p.x = inp.x; p.y = inp.y; }
        else if (ed < 4) { const k = Math.min(ed, lim) / ed; const r = this.grid.move(p.x, p.y, ex * k, ey * k, RULES.radius); p.x = r.x; p.y = r.y; }
        else this.forced(p);
      } else {
        const r = this.grid.move(p.x, p.y, dx, dy, RULES.radius); p.x = r.x; p.y = r.y;
      }
      if (px || py) { const r = this.grid.move(p.x, p.y, px, py, RULES.radius); p.x = r.x; p.y = r.y; if (inp.ext) this.forcedSoft(p); }
      p.moving = ml > 0.1;
      if (ml > 0.1 && p.attackT <= 0) p.face = Math.atan2(my, mx);
      // dodge roll
      if (inp.dodge && p.dodgeCd <= 0 && p.dodgeT <= 0) {
        let ddx = mx, ddy = my; if (hypot(ddx, ddy) < 0.1) { ddx = Math.cos(p.face); ddy = Math.sin(p.face); }
        const l = hypot(ddx, ddy); p.ddx = ddx / l; p.ddy = ddy / l;
        p.dodgeT = RULES.dodgeTime; p.dodgeCd = RULES.dodgeCd; p.invulnT = Math.max(p.invulnT, RULES.dodgeInvuln);
        this.emit({ e: 'dodge', id: p.id, x: p.x, y: p.y, dx: p.ddx, dy: p.ddy });
      }
    }
    // knockback impulse
    if (p.kx || p.ky) {
      const r = this.grid.move(p.x, p.y, p.kx * dt, p.ky * dt, RULES.radius); p.x = r.x; p.y = r.y;
      const k = Math.exp(-7 * dt); p.kx *= k; p.ky *= k;
      if (Math.abs(p.kx) + Math.abs(p.ky) < 0.3) { p.kx = p.ky = 0; }
      this.forcedSoft(p);
    }
    p.vx = (p.x - ox) / dt; p.vy = (p.y - oy) / dt;
    { const k = Math.exp(-dt / 0.09); p.avx = (p.avx || 0) * k + p.vx * (1 - k); p.avy = (p.avy || 0) * k + p.vy * (1 - k); }
    p.inBush = this.grid.at(p.x, p.y) === '*';

    // queued burst shots
    for (let i = p.burst.length - 1; i >= 0; i--) {
      const b = p.burst[i]; b.t -= dt;
      if (b.t <= 0) { p.burst.splice(i, 1); this.fireBolt(p, h.attack, b.a, false); }
    }

    // attack / super
    if (this.ball && this.ball.carrier === p.id && !p.leap && !p.dash) {
      const aim = this.resolveAim(p, inp, false);
      if (aim) p.aimA = aim.a;
      if (inp.sup && p.superCharge >= 1 && aim) { p.superCharge = 0; p.superT = 0.5; this.kickBall(p, aim.a, true); }
      else if (inp.fire && p.cdT <= 0 && p.dodgeT <= 0 && aim) { p.cdT = 0.35; this.kickBall(p, aim.a, false); }
    } else if (!p.leap && !p.dash) {
      const aim = this.resolveAim(p, inp, false);
      if (aim) p.aimA = aim.a;
      if (inp.sup && p.superCharge >= 1) {
        const sa = this.resolveAim(p, inp, true);
        if (sa) this.useSuper(p, sa);
      } else if (inp.fire && p.ammo >= 1 && p.cdT <= 0 && p.dodgeT <= 0 && aim) {
        this.attack(p, aim);
      }
    }
  }

  forced(p) { p.posSeq++; }
  forcedSoft(p) { if (!p._fs || this.time - p._fs > 0.12) { p._fs = this.time; p.posSeq++; } }

  // aim: input gives a target point (tx,ty) or asks for auto-aim. Returns {a, d, x, y}
  resolveAim(p, inp, sup) {
    const h = this.hero(p), spec = sup ? h.super : h.attack;
    const range = spec.range || spec.radius || 3;
    if (this.ball && this.ball.carrier === p.id && (inp.auto || inp.tx == null)) {
      const G = this.goals[1 - p.team], a = Math.atan2(G.cy - p.y, G.cx - p.x), d = hypot(G.cx - p.x, G.cy - p.y);
      return { a, d, x: G.cx, y: G.cy };
    }
    if (inp.auto || inp.tx == null) {
      const t = this.autoAim(p, range * 1.08, spec, inp.view);
      if (t) return t;
      if (inp.auto) return { a: p.face, d: range, x: p.x + Math.cos(p.face) * range, y: p.y + Math.sin(p.face) * range };
      return null;
    }
    const dx = inp.tx - p.x, dy = inp.ty - p.y; let d = hypot(dx, dy);
    const a = d > 0.01 ? Math.atan2(dy, dx) : p.face;
    d = clamp(d, 0.6, range);
    return { a, d, x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
  }

  // Auto-aim (F key, keyboard schemes, tap-to-shoot): the nearest enemy you can actually hit.
  // Bolts need a clear line, lobs don't. Moving targets are led by solving where the shot and the
  // target meet. If nobody is in range it still turns toward the nearest enemy you can see.
  // view = what that player's screen shows on the ground, [yTop, yBot, xLeftTop, xRightTop, xLeftBot,
  // xRightBot] (the camera looks down at an angle, so it's a trapezoid). Auto-aim only picks enemies
  // inside it: you never turn toward, or shoot at, someone you can't see on your screen.
  inView(view, q) {
    if (!view) return true;
    const m = 0.3, [yT, yB, xlT, xrT, xlB, xrB] = view;
    if (q.y < yT - m || q.y > yB + m) return false;
    const f = clamp((q.y - yT) / Math.max(0.01, yB - yT), 0, 1);
    return q.x >= xlT + (xlB - xlT) * f - m && q.x <= xrT + (xrB - xrT) * f + m;
  }
  autoAim(p, range, spec, view) {
    const lob = spec.type === 'lob' || spec.type === 'megabomb' || spec.type === 'totem' || spec.type === 'whirlpool' || spec.type === 'leap' || spec.type === 'turret';
    let best = null, bd = 1e9, near = null, nd = 1e9;
    for (const q of this.players) {
      if (!q.alive || !this.enemies(p, q) || !this.visibleTo(p.team, q) || !this.inView(view, q)) continue;
      const d = hypot(q.x - p.x, q.y - p.y);
      const clear = lob || this.grid.los(p.x, p.y, q.x, q.y);
      // out-of-range fallback: the nearest enemy you can see on screen, ones in the open first
      const nsc = d + (clear ? 0 : 50);
      if (nsc < nd) { nd = nsc; near = q; }
      if (d > range + RULES.radius) continue;
      const score = d + (clear ? 0 : 100); // nearest first; behind a wall only if nothing else
      if (score < bd) { bd = score; best = q; }
    }
    for (const t of this.turrets) {
      if (t.team === p.team || !this.inView(view, t)) continue; const d = hypot(t.x - p.x, t.y - p.y);
      if (d < range && (lob || this.grid.los(p.x, p.y, t.x, t.y)) && d + 1.5 < bd) { bd = d + 1.5; best = t; }
    }
    if (!best && this.mode === 'showdown') {
      // aim at the nearest power box
      let bc = null, cd = range;
      for (const [i] of this.grid.crateHp) { const cx = i % this.grid.w + 0.5, cy = Math.floor(i / this.grid.w) + 0.5; const d = hypot(cx - p.x, cy - p.y); if (d < cd) { cd = d; bc = { x: cx, y: cy, vx: 0, vy: 0 }; } }
      best = bc;
    }
    if (!best && near) best = near; // out of range: at least shoot toward them
    if (!best) return null;
    let tx = best.x, ty = best.y;
    // lead with the smoothed velocity (av*): the raw per-step one jitters, most of all for online
    // guests whose reported position arrives every other step
    let vx = best.avx ?? best.vx ?? 0, vy = best.avy ?? best.vy ?? 0;
    const vl = hypot(vx, vy); if (vl > 4.5) { vx *= 4.5 / vl; vy *= 4.5 / vl; } // don't over-lead a dash or knockback
    if (vx || vy) {
      let t = 0;
      if (spec.speed) {
        // solve |D + V t| = s t for the first t > 0
        const Dx = tx - p.x, Dy = ty - p.y, s = spec.speed;
        const a = vx * vx + vy * vy - s * s, b = 2 * (Dx * vx + Dy * vy), c = Dx * Dx + Dy * Dy;
        if (Math.abs(a) < 1e-6) t = b < 0 ? -c / b : 0;
        else { const disc = b * b - 4 * a * c; if (disc >= 0) { const r1 = (-b - Math.sqrt(disc)) / (2 * a), r2 = (-b + Math.sqrt(disc)) / (2 * a); t = Math.min(...[r1, r2].filter((x) => x > 0), 9); if (t === 9) t = 0; } }
        t = Math.min(t, (spec.range || 6) / s + 0.1);
      } else if (spec.flight) {
        // lobs land after a fixed time that depends on the throw distance (see fireLob); iterate once
        const fl = (d) => spec.flight * (0.55 + 0.45 * clamp(d, 1, spec.range) / spec.range);
        t = fl(hypot(tx - p.x, ty - p.y)); t = fl(hypot(tx + vx * t - p.x, ty + vy * t - p.y));
      }
      tx += vx * t; ty += vy * t;
    }
    const a = Math.atan2(ty - p.y, tx - p.x), d = clamp(hypot(tx - p.x, ty - p.y), 0.6, spec.range || 3);
    return { a, d, x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
  }

  attack(p, aim) {
    const h = this.hero(p), A = h.attack;
    p.ammo -= 1; p.cdT = A.cd; p.attackT = 0.3; p.face = aim.a; p.revealT = 1.2; p.combatT = Math.min(p.combatT, 0.5);
    this.emit({ e: 'shot', id: p.id, hero: p.hero, x: p.x, y: p.y, a: aim.a });
    if (A.type === 'bolt' || A.type === 'cone') {
      const volley = new Set();
      const n = A.count || 1;
      for (let i = 0; i < n; i++) {
        const off = n > 1 ? (i / (n - 1) - 0.5) * A.spread : 0;
        if (A.burst && i > 0) p.burst.push({ t: A.burst * i, a: aim.a + off });
        else this.fireBolt(p, A, aim.a + off + (A.type === 'cone' ? (Math.random() - 0.5) * 0.06 : 0), false, A.type === 'cone' ? volley : null);
      }
    } else if (A.type === 'lob') {
      this.fireLob(p, A, aim, false);
    } else if (A.type === 'slash') {
      const dmg = A.dmg * this.dmgMult(p);
      // small lunge
      const r = this.grid.move(p.x, p.y, Math.cos(aim.a) * 0.45, Math.sin(aim.a) * 0.45, RULES.radius); p.x = r.x; p.y = r.y; this.forcedSoft(p);
      this.emit({ e: 'slash', id: p.id, x: p.x, y: p.y, a: aim.a, r: A.range, hero: p.hero });
      for (const q of this.players) {
        if (!q.alive || !this.enemies(p, q)) continue;
        const d = hypot(q.x - p.x, q.y - p.y);
        if (d < A.range + RULES.radius && Math.abs(angDiff(Math.atan2(q.y - p.y, q.x - p.x), aim.a)) < A.arc / 2 + 0.25 && this.grid.los(p.x, p.y, q.x, q.y)) this.damage(p, q, dmg, {});
      }
      for (const t of this.turrets) if (t.team !== p.team && hypot(t.x - p.x, t.y - p.y) < A.range + (t.r || 0.45)) this.damageTurret(p, t, dmg);
      if (this.mode === 'showdown') this.hitCratesArc(p, aim.a, A.range, dmg);
    }
  }

  fireBolt(p, spec, a, sup, volley) {
    const pr = {
      id: nid(), kind: 'bolt', owner: p.id, team: p.team, hero: p.hero, sup,
      x: p.x + Math.cos(a) * 0.35, y: p.y + Math.sin(a) * 0.35, vx: Math.cos(a) * spec.speed, vy: Math.sin(a) * spec.speed,
      dist: 0, max: spec.range, dmg: spec.dmg * this.dmgMult(p), width: spec.width || 0.2, pierce: !!spec.pierce || sup, slow: spec.slow || 0,
      hit: volley || new Set(), a,
    };
    this.projectiles.push(pr);
    return pr;
  }

  fireLob(p, spec, aim, sup) {
    const d = clamp(hypot(aim.x - p.x, aim.y - p.y), 1, spec.range);
    const tx = p.x + Math.cos(aim.a) * d, ty = p.y + Math.sin(aim.a) * d;
    const T = spec.flight * (0.55 + 0.45 * d / spec.range);
    this.projectiles.push({
      id: nid(), kind: 'lob', owner: p.id, team: p.team, hero: p.hero, sup,
      sx: p.x, sy: p.y, tx, ty, x: p.x, y: p.y, z: 0, t: 0, T, dmg: spec.dmg * this.dmgMult(p), heal: spec.heal || 0,
      radius: spec.radius, breakWalls: sup, a: aim.a,
    });
  }

  useSuper(p, aim) {
    const h = this.hero(p), S = h.super;
    p.superCharge = 0; p.superT = 0.5; p.face = aim.a; p.revealT = 1.5; p.combatT = Math.min(p.combatT, 0.5);
    this.emit({ e: 'super', id: p.id, hero: p.hero, x: p.x, y: p.y, a: aim.a, tx: aim.x, ty: aim.y });
    switch (S.type) {
      case 'lance': this.fireBolt(p, S, aim.a, true); break;
      case 'megabomb': this.fireLob(p, S, aim, true); break;
      case 'charge': p.dash = { t: S.range / S.speed, speed: S.speed, dx: Math.cos(aim.a), dy: Math.sin(aim.a), hit: new Set() }; this.forced(p); break;
      case 'ring': {
        this.emit({ e: 'boom', x: p.x, y: p.y, r: S.radius, hero: p.hero, sup: true });
        for (const q of this.players) {
          if (!q.alive || !this.enemies(p, q)) continue;
          const dx = q.x - p.x, dy = q.y - p.y, d = hypot(dx, dy);
          if (d < S.radius + RULES.radius) {
            this.damage(p, q, S.dmg * this.dmgMult(p), { sup: true });
            const k = 9 * (1 - d / (S.radius + 1)); q.kx += dx / (d || 1) * k; q.ky += dy / (d || 1) * k; this.forced(q);
          }
        }
        this.hitTurretsNear(p, p.x, p.y, S.radius, S.dmg * this.dmgMult(p));
        if (this.mode === 'showdown') this.hitCratesRadius(p, p.x, p.y, S.radius, S.dmg);
        break;
      }
      case 'totem': {
        const s = this.grid.nearestFree(aim.x, aim.y);
        this.areas.push({ id: nid(), kind: 'totem', x: s.x, y: s.y, r: S.radius, t: S.time, T: S.time, owner: p.id, team: p.team, heal: S.heal, dmg: S.dmg * this.dmgMult(p), tick: 0 });
        break;
      }
      case 'whirlpool':
        this.areas.push({ id: nid(), kind: 'whirlpool', x: aim.x, y: aim.y, r: S.radius, t: S.time, T: S.time, owner: p.id, team: p.team, dmg: S.dmg * this.dmgMult(p), pull: S.pull, tick: 0 });
        break;
      case 'leap': {
        const d = clamp(hypot(aim.x - p.x, aim.y - p.y), 1, S.range);
        let tx = p.x + Math.cos(aim.a) * d, ty = p.y + Math.sin(aim.a) * d;
        const s = this.grid.nearestFree(tx, ty); tx = s.x; ty = s.y;
        p.leap = { t: 0, T: S.time || 0.5, sx: p.x, sy: p.y, tx, ty };
        this.forced(p);
        break;
      }
      case 'turret': {
        const d = clamp(hypot(aim.x - p.x, aim.y - p.y), 0.8, S.range);
        const s = this.grid.nearestFree(p.x + Math.cos(aim.a) * d, p.y + Math.sin(aim.a) * d);
        // one turret per owner
        this.turrets = this.turrets.filter((t) => { if (t.owner === p.id) { this.emit({ e: 'tdie', id: t.id, x: t.x, y: t.y }); return false; } return true; });
        this.turrets.push({ id: nid(), owner: p.id, team: p.team, x: s.x, y: s.y, hp: S.hp, maxHp: S.hp, t: S.time, fireT: 0.6, aim: aim.a, dmg: S.dmg * this.dmgMult(p), rate: S.rate, reach: S.reach });
        break;
      }
    }
  }

  landLeap(p, L) {
    const S = this.hero(p).super;
    this.setPos(p, L.tx, L.ty);
    this.emit({ e: 'boom', x: p.x, y: p.y, r: S.radius, hero: p.hero, sup: true });
    for (const q of this.players) {
      if (!q.alive || !this.enemies(p, q)) continue;
      const dx = q.x - p.x, dy = q.y - p.y, d = hypot(dx, dy);
      if (d < S.radius + RULES.radius) { this.damage(p, q, S.dmg * this.dmgMult(p), { sup: true }); q.kx += dx / (d || 1) * 4; q.ky += dy / (d || 1) * 4; this.forced(q); }
    }
    this.hitTurretsNear(p, p.x, p.y, S.radius, S.dmg);
    if (this.mode === 'showdown') this.hitCratesRadius(p, p.x, p.y, S.radius, S.dmg);
  }

  // ---------- projectiles ----------
  updateProjectiles(dt) {
    const keep = [];
    for (const pr of this.projectiles) {
      if (pr.kind === 'bolt' ? this.stepBolt(pr, dt) : this.stepLob(pr, dt)) keep.push(pr);
    }
    this.projectiles = keep;
  }

  stepBolt(pr, dt) {
    const owner = this.byId(pr.owner);
    const sp = hypot(pr.vx, pr.vy), stepLen = sp * dt, n = Math.max(1, Math.ceil(stepLen / 0.2));
    for (let s = 0; s < n; s++) {
      pr.x += pr.vx * dt / n; pr.y += pr.vy * dt / n; pr.dist += stepLen / n;
      const ti = Math.floor(pr.x), tj = Math.floor(pr.y), c = this.grid.tile(ti, tj);
      if (SHOT_BLOCK.has(c)) {
        if (c === 'C' && owner) this.damageCrate(ti, tj, pr.dmg, owner);
        if (pr.sup && pr.hero === 'nova' && c === '#') { this.breakTile(ti, tj); continue; }
        this.emit({ e: 'phit', x: pr.x - pr.vx / sp * 0.15, y: pr.y - pr.vy / sp * 0.15, hero: pr.hero, wall: true }); return false;
      }
      if (this.over) continue;
      for (const q of this.players) {
        if (!q.alive || q.team === pr.team || pr.hit.has(q.id) || q.leap) continue;
        if (hypot(q.x - pr.x, q.y - pr.y) < RULES.radius + pr.width) {
          pr.hit.add(q.id);
          if (owner) this.damage(owner, q, pr.dmg, { sup: pr.sup, slow: pr.slow, from: { x: q.x - pr.vx, y: q.y - pr.vy } });
          this.emit({ e: 'phit', x: pr.x, y: pr.y, hero: pr.hero });
          if (!pr.pierce) return false;
        }
      }
      for (const t of this.turrets) {
        if (t.team === pr.team || pr.hit.has(t.id)) continue;
        if (hypot(t.x - pr.x, t.y - pr.y) < (t.r || 0.45) + pr.width) { pr.hit.add(t.id); if (owner) this.damageTurret(owner, t, pr.dmg); this.emit({ e: 'phit', x: pr.x, y: pr.y, hero: pr.hero }); if (!pr.pierce) return false; }
      }
      if (pr.dist >= pr.max) return false;
    }
    return true;
  }

  stepLob(pr, dt) {
    pr.t += dt; const f = clamp(pr.t / pr.T, 0, 1);
    pr.x = pr.sx + (pr.tx - pr.sx) * f; pr.y = pr.sy + (pr.ty - pr.sy) * f; pr.z = Math.sin(f * Math.PI) * (1.2 + hypot(pr.tx - pr.sx, pr.ty - pr.sy) * 0.22);
    if (f < 1) return true;
    const owner = this.byId(pr.owner);
    this.emit({ e: 'boom', x: pr.tx, y: pr.ty, r: pr.radius, hero: pr.hero, sup: pr.sup, heal: pr.heal > 0 });
    if (this.over) return false;
    for (const q of this.players) {
      if (!q.alive) continue;
      const d = hypot(q.x - pr.tx, q.y - pr.ty);
      if (d > pr.radius + RULES.radius) continue;
      if (q.team !== pr.team) { if (owner) this.damage(owner, q, pr.dmg, { sup: pr.sup, from: { x: pr.sx, y: pr.sy } }); }
      else if (pr.heal && owner && q.hp < q.maxHp) this.heal(owner, q, pr.heal);
    }
    if (owner) this.hitTurretsNear(owner, pr.tx, pr.ty, pr.radius, pr.dmg);
    if (owner && (pr.breakWalls || this.mode === 'showdown')) {
      const R = pr.radius;
      for (let j = Math.floor(pr.ty - R); j <= Math.floor(pr.ty + R); j++) for (let i = Math.floor(pr.tx - R); i <= Math.floor(pr.tx + R); i++) {
        if (hypot(i + 0.5 - pr.tx, j + 0.5 - pr.ty) > R + 0.3) continue;
        const c = this.grid.tile(i, j);
        if (c === '#' && pr.breakWalls) this.breakTile(i, j);
        if (c === 'C') this.damageCrate(i, j, pr.dmg, owner);
      }
    }
    return false;
  }

  // ---------- damage ----------
  damage(src, q, amount, opts = {}) {
    if (!q.alive || q.invulnT > 0) { if (q.alive) this.emit({ e: 'dmg', id: q.id, x: q.x, y: q.y, n: 0, miss: true }); return; }
    amount = Math.round(amount / (1 + this.ballBoost(q.team)));
    let a = amount;
    if (q.shield > 0) { const s = Math.min(q.shield, a); q.shield -= s; a -= s; }
    q.hp -= a; q.combatT = 0; q.hitT = 0.15; q.lastHitBy = src.id; q.lastHitT = this.time;
    if (opts.slow) q.slowT = opts.slow;
    src.combatT = 0; src.damage += amount;
    if (!opts.sup && !opts.turret) {
      const h = this.hero(src);
      src.superCharge = Math.min(1, src.superCharge + this.superMul * amount / h.superCost * (this.mode === 'ball' ? 1 + this.ballBoost(src.team) : this.underdog.has(src.team) ? 1 + RULES.underdogCharge : 1));
    }
    const fr = opts.from || src; // where the hit came from, so the victim's screen can point at it
    this.emit({ e: 'dmg', id: q.id, x: q.x, y: q.y, n: amount, by: src.id, sup: !!opts.sup, sx: Math.round(fr.x * 100) / 100, sy: Math.round(fr.y * 100) / 100, area: opts.area || undefined });
    if (q.hp <= 0) this.knockOut(q, src);
    else if (opts.sup && this.ball && this.ball.carrier === q.id) this.dropBall(q, 3);
  }

  heal(src, q, amount) {
    amount *= this.modeMod(src).heal;
    const before = q.hp; q.hp = Math.min(q.maxHp, q.hp + amount); const got = Math.round(q.hp - before);
    if (got > 0) {
      src.healing += got;
      if (src !== q) { const h = this.hero(src); src.superCharge = Math.min(1, src.superCharge + this.superMul * got / h.superCost * 0.6); }
      this.emit({ e: 'heal', id: q.id, x: q.x, y: q.y, n: got });
    }
  }

  damageTurret(src, t, amount) {
    if (t.core && (this.over || this.coreShield > 0)) return;
    t.hp -= amount; this.emit({ e: 'dmg', tid: t.id, x: t.x, y: t.y, n: Math.round(amount), by: src.id, core: t.core ? 1 : undefined });
    const h = this.hero(src); src.superCharge = Math.min(1, src.superCharge + this.superMul * amount / h.superCost * (t.core ? 0.25 : 0.5));
    if (t.core) { src.coreDmg = (src.coreDmg || 0) + amount; t.hitT = this.time; if (t.hp <= 0) { t.hp = 0; this.emit({ e: 'coreBreak', team: t.team, x: t.x, y: t.y }); this.finish(1 - t.team, 'broke the enemy core'); } return; }
    if (t.hp <= 0) { this.turrets = this.turrets.filter((u) => u !== t); this.emit({ e: 'tdie', id: t.id, x: t.x, y: t.y }); }
  }
  hitTurretsNear(src, x, y, r, dmg, hitSet) {
    for (const t of [...this.turrets]) if (t.team !== src.team && hypot(t.x - x, t.y - y) < r + (t.r || 0.45) && !(hitSet && hitSet.has(t.id))) { if (hitSet) hitSet.add(t.id); this.damageTurret(src, t, dmg); }
  }

  breakTile(i, j) {
    const c = this.grid.tile(i, j);
    if (c !== '#') return;
    this.grid.set(i, j, '.');
    this.emit({ e: 'wall', i, j });
  }
  damageCrate(i, j, dmg, src) {
    const idx = j * this.grid.w + i;
    if (!this.grid.crateHp.has(idx)) return;
    const hp = this.grid.crateHp.get(idx) - dmg;
    this.emit({ e: 'crateHit', i, j });
    if (src) { const h = this.hero(src); src.superCharge = Math.min(1, src.superCharge + this.superMul * Math.min(dmg, 1500) / h.superCost * 0.35); }
    if (hp <= 0) {
      this.grid.crateHp.delete(idx); this.grid.set(i, j, '.');
      this.emit({ e: 'crate', i, j });
      this.spawnPickup('cube', i + 0.5, j + 0.5, 0);
    } else this.grid.crateHp.set(idx, hp);
  }
  hitCratesRadius(src, x, y, r, dmg) {
    for (let j = Math.floor(y - r); j <= Math.floor(y + r); j++) for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++)
      if (this.grid.tile(i, j) === 'C' && hypot(i + 0.5 - x, j + 0.5 - y) < r + 0.6) this.damageCrate(i, j, dmg, src);
  }
  hitCratesArc(src, a, r, dmg) {
    const x = src.x + Math.cos(a) * r * 0.6, y = src.y + Math.sin(a) * r * 0.6;
    this.hitCratesRadius(src, x, y, r * 0.55, dmg);
  }

  knockOut(q, src) {
    if (this.ball && this.ball.carrier === q.id) this.dropBall(q, 1.5);
    q.alive = false; q.hp = 0; q.deaths++; q.dash = q.leap = null; q.burst = []; q.kx = q.ky = 0; q.dodgeT = 0;
    if (src && src !== q) src.kills++;
    this.emit({ e: 'ko', id: q.id, by: src ? src.id : null, x: q.x, y: q.y });
    // drop loot
    if (q.shards > 0) {
      for (let k = 0; k < q.shards; k++) this.spawnPickup('shard', q.x, q.y, 1.4);
      q.shards = 0;
    }
    if (this.mode === 'showdown') {
      const n = q.cubes; q.cubes = 0; q.maxHp = this.hero(q).hp;
      for (let k = 0; k < Math.max(1, n); k++) this.spawnPickup('cube', q.x, q.y, 1.2);
    }
    if (this.mode === 'bounty' && src && src.team !== q.team) {
      this.score[src.team] += q.bounty;
      this.emit({ e: 'bounty', id: src.id, n: q.bounty });
      src.bounty = Math.min(7, src.bounty + 1); q.bounty = 2;
    }
    // respawn rules
    const resp = this.def.respawn;
    if (resp > 0) {
      // the losing team comes back faster
      let t = resp;
      if (this.underdog.has(q.team)) t -= 1;
      else if (this.underdog.size && !this.underdog.has(q.team)) t += 1;
      if (this.mode === 'shards' && this.countdown && this.countdown.team !== q.team) t -= 0.5;
      q.respawnT = Math.max(1.5, t);
    } else if (this.mode === 'showdown' && this.isDuos()) {
      const mate = this.players.find((o) => o !== q && o.team === q.team && o.alive);
      if (mate && this.time < 110) q.respawnT = 8; else q.respawnT = 0;
    } else q.respawnT = 0;
  }

  respawn(p) {
    const h = this.hero(p);
    p.alive = true; p.hp = p.maxHp; p.ammo = h.attack.ammo; p.invulnT = 1.6; p.slowT = 0; p.combatT = 9;
    if (this.def.teams) {
      const list = p.team === 0 ? this.spawns.a : this.spawns.b;
      const s = list[Math.floor(Math.random() * list.length)];
      this.setPos(p, s.x, s.y); p.face = p.team === 0 ? 0 : Math.PI;
    } else {
      const mate = this.players.find((o) => o !== p && o.team === p.team && o.alive);
      const s = mate ? this.grid.nearestFree(mate.x + 0.8, mate.y) : this.center;
      this.setPos(p, s.x, s.y);
    }
    this.emit({ e: 'spawn', id: p.id, x: p.x, y: p.y });
  }

  // ---------- areas / turrets / pickups ----------
  updateAreas(dt) {
    for (const a of this.areas) {
      a.t -= dt; a.tick -= dt;
      if (a.tick > 0) continue;
      a.tick = 0.5;
      const owner = this.byId(a.owner);
      for (const q of this.players) {
        if (!q.alive || hypot(q.x - a.x, q.y - a.y) > a.r + RULES.radius) continue;
        if (q.team !== a.team) { if (owner && a.dmg) this.damage(owner, q, a.dmg * 0.5, { sup: true, from: a, area: a.kind }); }
        else if (a.kind === 'totem' && owner) this.heal(owner, q, a.heal * 0.5);
      }
    }
    this.areas = this.areas.filter((a) => a.t > 0);
  }

  updateTurrets(dt) {
    for (const t of this.turrets) {
      if (t.core) continue; // Core Breach cores don't shoot or expire
      t.t -= dt; t.fireT -= dt;
      let best = null, bd = t.reach;
      for (const q of this.players) {
        if (!q.alive || q.team === t.team || !this.visibleTo(t.team, q)) continue;
        const d = hypot(q.x - t.x, q.y - t.y);
        if (d < bd && this.grid.los(t.x, t.y, q.x, q.y)) { bd = d; best = q; }
      }
      if (best) {
        const tt = bd / 12; const a = Math.atan2(best.y + best.vy * tt * 0.5 - t.y, best.x + best.vx * tt * 0.5 - t.x);
        t.aim = a;
        if (t.fireT <= 0) {
          t.fireT = t.rate;
          const owner = this.byId(t.owner);
          if (owner) {
            const pr = this.fireBolt(owner, { speed: 12, range: t.reach + 0.5, dmg: t.dmg / this.dmgMult(owner), width: 0.18 }, a, false);
            pr.x = t.x + Math.cos(a) * 0.4; pr.y = t.y + Math.sin(a) * 0.4; pr.turret = true; pr.team = t.team;
            this.emit({ e: 'shot', tid: t.id, hero: 'gizmo', x: t.x, y: t.y, a, turret: true });
          }
        }
      }
    }
    this.turrets = this.turrets.filter((t) => { if (!t.core && t.t <= 0) { this.emit({ e: 'tdie', id: t.id, x: t.x, y: t.y }); return false; } return true; });
  }

  spawnPickup(kind, x, y, spread) {
    const a = Math.random() * TAU, d = spread * (0.4 + Math.random() * 0.8);
    const t = this.grid.nearestFree(x + Math.cos(a) * d, y + Math.sin(a) * d);
    const pk = { id: nid(), kind, x, y, tx: t.x, ty: t.y, sx: x, sy: y, f: 0, born: this.time };
    this.pickups.push(pk);
    return pk;
  }

  updatePickups(dt) {
    for (const pk of this.pickups) {
      if (pk.f < 1) { pk.f = Math.min(1, pk.f + dt * 2.2); pk.x = pk.sx + (pk.tx - pk.sx) * pk.f; pk.y = pk.sy + (pk.ty - pk.sy) * pk.f; continue; }
      for (const p of this.players) {
        if (!p.alive || hypot(p.x - pk.x, p.y - pk.y) > 0.7) continue;
        pk.taken = true;
        if (pk.kind === 'shard') { p.shards++; }
        if (pk.kind === 'cube') { p.cubes++; const add = this.hero(p).hp * RULES.cubeBonus; p.maxHp += add; p.hp += add; }
        this.emit({ e: 'pick', id: p.id, kind: pk.kind, x: pk.x, y: pk.y });
        break;
      }
    }
    this.pickups = this.pickups.filter((p) => !p.taken);
  }

  // ---------- storm ----------
  inStorm(p) { return this.storm && hypot(p.x - this.center.x, p.y - this.center.y) > this.storm.r; }
  updateStorm(dt) {
    const S = this.storm; if (!S) return;
    const t = this.mode === 'knockout' ? this.roundT : this.time;
    if (t > S.start) {
      const f = clamp((t - S.start) / (S.end - S.start), 0, 1);
      const e = f * f * (3 - 2 * f);
      S.r = S.r0 + (S.rEnd - S.r0) * e;
      if (t > S.end) S.r = Math.max(0, S.rEnd * (1 - clamp((t - S.end) / (S.final - S.end), 0, 1)));
    }
    S.tick = (S.tick || 0) - dt;
    if (S.tick > 0) return;
    S.tick = 0.5;
    const dmg = 450 + Math.max(0, t - S.start) * 6;
    for (const p of this.players) if (p.alive && this.inStorm(p)) {
      p.hp -= dmg; p.combatT = 0; this.emit({ e: 'dmg', id: p.id, x: p.x, y: p.y, n: dmg, storm: true });
      if (p.hp <= 0) this.knockOut(p, p.lastHitBy && this.time - (p.lastHitT || 0) < 4 ? this.byId(p.lastHitBy) : null);
    }
  }

  // ---------- modes ----------
  isDuos() { return this.mode === 'showdown' && this.players.some((p, i) => this.players.some((o, k) => k !== i && o.team === p.team)); }
  teamAlive(team) { return this.players.some((p) => p.team === team && (p.alive || p.respawnT > 0)); }

  updateMode(dt) {
    const m = this.mode;
    if (this.def.time) { this.timeLeft = Math.max(0, this.timeLeft - dt); }
    this.udT = (this.udT || 0) - dt;
    if (this.udT <= 0) { this.udT = 1; this.computeUnderdog(); }

    if (m === 'core') {
      this.coreShield = Math.max(0, (this.coreShield || 0) - dt);
      const c0 = this.core(0), c1 = this.core(1);
      // cores slowly mend when nobody has hit them for a while
      for (const c of [c0, c1]) if (c && c.hp > 0 && !this.overtime && this.time - (c.hitT || -99) > 6) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.004 * dt);
      this.score = [c0 ? Math.ceil(c0.hp / c0.maxHp * 100) : 0, c1 ? Math.ceil(c1.hp / c1.maxHp * 100) : 0];
      if (this.timeLeft <= 0 && !this.over) {
        const f0 = c0 ? c0.hp / c0.maxHp : 0, f1 = c1 ? c1.hp / c1.maxHp : 0;
        // level at the buzzer: overtime, cores stop mending and the next hit on a core decides it
        this.settle(f0 > f1 + 0.0001 ? 0 : f1 > f0 + 0.0001 ? 1 : -1, dt, 'kept more of their core', 'hit the enemy core in overtime');
      }
    }
    if (m === 'shards') {
      this.mineT -= dt;
      if (this.mineT <= 0) {
        this.mineT = 7;
        this.spawnPickup('shard', this.center.x, this.center.y, 1.8);
        this.emit({ e: 'mine', x: this.center.x, y: this.center.y });
      }
      const held = [0, 1].map((t) => this.players.reduce((s, p) => s + (p.team === t && p.alive ? p.shards : 0), 0));
      this.score = held;
      const lead = held[0] > held[1] ? 0 : held[1] > held[0] ? 1 : -1;
      if (lead >= 0 && held[lead] >= 10) {
        if (!this.countdown || this.countdown.team !== lead) { this.countdown = { team: lead, t: 15 }; this.emit({ e: 'countdown', team: lead }); }
        this.countdown.t -= dt;
        if (this.countdown.t <= 0) this.finish(lead, 'held the shards');
      } else if (this.countdown) { this.countdown = null; this.emit({ e: 'countdownStop' }); }
      if (this.timeLeft <= 0 && !this.over) this.settle(lead, dt, 'had more shards at the buzzer', 'took the lead in overtime');
    }
    if (m === 'bounty') {
      if (this.timeLeft <= 0 && !this.over) this.settle(this.score[0] > this.score[1] ? 0 : this.score[1] > this.score[0] ? 1 : -1, dt, 'collected more stars', 'won the next star in overtime');
    }
    if (m === 'zone') {
      const inZ = [0, 0];
      for (const p of this.players) if (p.alive && hypot(p.x - this.center.x, p.y - this.center.y) < this.zoneR) inZ[p.team]++;
      this.zoneState = inZ[0] && inZ[1] ? 'contested' : inZ[0] ? 0 : inZ[1] ? 1 : null;
      for (const t of [0, 1]) if (inZ[t] && !inZ[1 - t]) this.zoneProg[t] = Math.min(100, this.zoneProg[t] + dt * (0.9 + 0.35 * Math.min(3, inZ[t])) * (this.underdog.has(t) ? 1.3 : 1));
      this.score = this.zoneProg.map(Math.floor);
      if (this.zoneProg[0] >= 100) this.finish(0, 'took the zone');
      else if (this.zoneProg[1] >= 100) this.finish(1, 'took the zone');
      else if (this.timeLeft <= 0 && !this.over) this.settle(this.zoneProg[0] > this.zoneProg[1] ? 0 : this.zoneProg[1] > this.zoneProg[0] ? 1 : -1, dt, 'held the zone longer', 'took the zone in overtime');
    }
    if (m === 'ball') {
      if (this.timeLeft <= 0 && !this.over) {
        this.settle(this.score[0] > this.score[1] ? 0 : this.score[1] > this.score[0] ? 1 : -1, dt, 'scored more goals', 'scored the winning goal');
      }
    }
    if (m === 'knockout') {
      this.roundT += dt;
      if (this.roundT > 40 && !this.storm) {
        const R = Math.hypot(this.grid.w, this.grid.h) / 2;
        this.storm = { r: R, r0: R, start: 40, end: 75, rEnd: 2.5, final: 95 };
        this.emit({ e: 'storm' });
      }
      const alive = [0, 1].map((t) => this.players.some((p) => p.team === t && p.alive));
      if (!alive[0] || !alive[1]) {
        // both teams down in the same instant: no drawn rounds, the team that dealt more damage takes it
        const tie = !alive[0] && !alive[1];
        const w = alive[0] ? 0 : alive[1] ? 1 : this.tieBreak([0, 1]);
        this.roundWins[w]++;
        this.score = this.roundWins.slice();
        this.emit({ e: 'round', winner: w, round: this.round, tie: tie || undefined });
        if (this.roundWins[0] >= 2 || this.roundWins[1] >= 2) this.finish(this.roundWins[0] >= 2 ? 0 : 1, 'won the knockout');
        else { this.intermission = 3; this.lastRoundLoser = w >= 0 ? 1 - w : -1; }
      }
    }
    if (m === 'showdown') {
      const teams = new Set(this.players.filter((p) => p.alive || p.respawnT > 0).map((p) => p.team)), outNow = [];
      for (const p of this.players) {
        if (!this.placements.includes(p.team) && !teams.has(p.team)) { this.placements.push(p.team); outNow.push(p.team); }
      }
      // the last ones went down in the same instant: no draw, the one that dealt more damage wins
      const w = teams.size > 1 ? -1 : teams.size ? [...teams][0] : this.tieBreak(outNow.length ? outNow : this.placements.slice(-1));
      // teams knocked out in the same instant share a place: "tied" is how many others share it
      const losers = outNow.filter((t) => t !== w);
      for (const t of losers) this.emit({ e: 'out', team: t, place: teams.size + (teams.size ? 1 : 2), tied: losers.length - 1 });
      if (teams.size <= 1) {
        this.placements = this.placements.filter((t) => t !== w); this.placements.push(w);
        this.finish(w, teams.size ? 'last one standing' : 'dealt more damage in a double knockout');
      }
    }
  }

  // ---------- Strike Ball ----------
  resetBall() {
    this.ball = { x: this.center.x, y: this.center.y, z: 0, vx: 0, vy: 0, vz: 0, carrier: null, kicker: null, kickT: 9, power: false, last: -1, spin: 0 };
  }
  kickoff() {
    this.projectiles = []; this.areas = []; this.turrets = [];
    this.placeAll(); this.resetBall();
    // the team that just conceded gets a head start on its super
    if (this.lastConcede >= 0) for (const p of this.players) if (p.team === this.lastConcede) p.superCharge = Math.min(1, p.superCharge + 0.35);
    this.emit({ e: 'kickoff', x: this.center.x, y: this.center.y });
  }
  kickBall(p, a, power) {
    const B = this.ball, sp = power ? BALL.superKick : BALL.kick;
    B.carrier = null; B.kicker = p.id; B.kickT = 0; B.power = power; B.last = p.team;
    B.x = p.x + Math.cos(a) * 0.5; B.y = p.y + Math.sin(a) * 0.5;
    if (this.grid.shotBlocked(Math.floor(B.x), Math.floor(B.y))) { B.x = p.x; B.y = p.y; }
    B.vx = Math.cos(a) * sp; B.vy = Math.sin(a) * sp; B.z = 0.25; B.vz = power ? 3.2 : 1.6;
    p.face = a; p.attackT = 0.3; p.revealT = 1.2;
    this.emit({ e: 'kick', id: p.id, x: B.x, y: B.y, a, power, hero: p.hero });
  }
  dropBall(p, pop) {
    const B = this.ball, a = Math.random() * TAU;
    B.carrier = null; B.kicker = p.id; B.kickT = 0; B.power = false;
    B.x = p.x; B.y = p.y; B.vx = Math.cos(a) * pop; B.vy = Math.sin(a) * pop; B.z = 0.3; B.vz = 2;
    this.emit({ e: 'ballDrop', id: p.id, x: p.x, y: p.y });
  }
  updateBall(dt) {
    const B = this.ball; if (!B) return;
    B.kickT += dt;
    if (B.carrier != null) {
      const c = this.byId(B.carrier);
      if (!c || !c.alive) { B.carrier = null; }
      else {
        const a = c.attackT > 0 ? c.aimA : c.face;
        B.x = c.x + Math.cos(a) * 0.42; B.y = c.y + Math.sin(a) * 0.42; B.z = 0.12; B.vx = c.vx; B.vy = c.vy; B.vz = 0;
        B.spin += hypot(c.vx, c.vy) * dt * 3;
        if (!this.over) { B.kicker = c.id; this.checkGoal(); }
        return;
      }
    }
    // flight + bounces
    const sp = hypot(B.vx, B.vy);
    const n = Math.max(1, Math.ceil(sp * dt / 0.15));
    for (let s = 0; s < n; s++) {
      const h = dt / n;
      const nx = B.x + B.vx * h;
      if (this.ballBlocked(nx + Math.sign(B.vx) * BALL.r, B.y)) { this.ballWall(nx + Math.sign(B.vx) * BALL.r, B.y); B.vx = -B.vx * BALL.bounce; }
      else B.x = nx;
      const ny = B.y + B.vy * h;
      if (this.ballBlocked(B.x, ny + Math.sign(B.vy) * BALL.r)) { this.ballWall(B.x, ny + Math.sign(B.vy) * BALL.r); B.vy = -B.vy * BALL.bounce; }
      else B.y = ny;
      if (this.checkGoal()) return;
    }
    B.spin += sp * dt * 2.5;
    // height: a hop off the kick, small bounces
    B.vz -= 14 * dt; B.z += B.vz * dt;
    if (B.z < 0) { B.z = 0; B.vz = Math.abs(B.vz) > 1.2 ? -B.vz * 0.45 : 0; }
    const k = Math.exp(-BALL.friction * dt * (B.z > 0.05 ? 0.4 : 1)); B.vx *= k; B.vy *= k;
    if (hypot(B.vx, B.vy) < 0.05) { B.vx = B.vy = 0; B.power = false; }
    else if (hypot(B.vx, B.vy) < 6) B.power = false;
    // a ball that rolls to a stop on water (or any tile nobody can walk on) would be out of
    // reach forever: the current carries it back to the nearest walkable tile
    if (B.z < 0.05 && hypot(B.vx, B.vy) < 2 && MOVE_BLOCK.has(this.grid.at(B.x, B.y))) {
      const ci = Math.floor(B.x), cj = Math.floor(B.y); let best = null, bd = Infinity;
      for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
        const c = this.grid.tile(ci + di, cj + dj); if (c == null || MOVE_BLOCK.has(c)) continue;
        const d = hypot(ci + di + 0.5 - B.x, cj + dj + 0.5 - B.y); if (d < bd) { bd = d; best = { x: ci + di + 0.5, y: cj + dj + 0.5 }; }
      }
      if (best) { const dx = best.x - B.x, dy = best.y - B.y, l = hypot(dx, dy) || 1; B.vx = dx / l * 2.4; B.vy = dy / l * 2.4; }
      else { B.x = this.center.x; B.y = this.center.y; B.vx = B.vy = 0; }
    }
    if (this.over || this.goalPause > 0) return;
    // pick up
    let best = null, bd = BALL.grab;
    for (const p of this.players) {
      if (!p.alive || p.leap || p.dash) continue;
      if (p.id === B.kicker && B.kickT < BALL.regrab) continue;
      const d = hypot(p.x - B.x, p.y - B.y);
      if (d < bd) { bd = d; best = p; }
    }
    if (best && B.z < 0.6) {
      B.carrier = best.id; B.kicker = null; B.power = false; B.last = best.team;
      this.emit({ e: 'ballPick', id: best.id, x: B.x, y: B.y, team: best.team });
    }
  }
  ballBlocked(x, y) { const c = this.grid.at(x, y); return c === '#' || c === 'X' || c === 'C'; }
  ballWall(x, y) {
    const B = this.ball, i = Math.floor(x), j = Math.floor(y);
    if (B.power && this.grid.tile(i, j) === '#') { this.breakTile(i, j); return; }
    if (hypot(B.vx, B.vy) > 3) this.emit({ e: 'ballBounce', x: B.x, y: B.y });
  }
  checkGoal() {
    const B = this.ball;
    if (this.goalPause > 0 || this.over) return false;
    for (const G of this.goals) {
      const inside = G.team === 0 ? B.x < G.x + 0.62 : B.x > G.x - 0.62;
      if (inside && B.y > G.y0 && B.y < G.y1) {
        const scorer = 1 - G.team;
        this.score[scorer]++;
        const by = B.kicker != null ? this.byId(B.kicker) : null;
        const credit = by && by.team === scorer ? by : null;
        if (credit) credit.goals = (credit.goals || 0) + 1;
        this.emit({ e: 'goal', team: scorer, by: credit ? credit.id : null, x: B.x, y: B.y, own: !!(by && by.team !== scorer) });
        B.vx *= 0.2; B.vy *= 0.2; B.carrier = null;
        this.lastConcede = G.team;
        if (this.score[scorer] >= (this.def.goals || 2) || this.overtime) this.finish(scorer, 'scored the winning goal');
        else this.goalPause = BALL.goalPause;
        return true;
      }
    }
    return false;
  }

  startRound() {
    this.round++; this.roundT = 0; this.storm = null;
    this.projectiles = []; this.areas = []; this.turrets = [];
    for (const p of this.players) { p.superCharge = Math.max(p.superCharge, 0.25); p.shield = 0; }
    this.placeAll();
    if (this.lastRoundLoser >= 0) for (const p of this.players) if (p.team === this.lastRoundLoser) { p.shield = 900; p.superCharge = Math.max(p.superCharge, 0.6); }
    this.emit({ e: 'roundStart', round: this.round, underdog: this.lastRoundLoser });
  }

  computeUnderdog() {
    const u = new Set(), m = this.mode, s = this.score;
    if (m === 'shards' && Math.abs(s[0] - s[1]) >= 3) u.add(s[0] < s[1] ? 0 : 1);
    if (m === 'bounty' && Math.abs(s[0] - s[1]) >= 4) u.add(s[0] < s[1] ? 0 : 1);
    if (m === 'zone' && Math.abs(this.zoneProg[0] - this.zoneProg[1]) >= 18) u.add(this.zoneProg[0] < this.zoneProg[1] ? 0 : 1);
    if (m === 'knockout' && this.lastRoundLoser >= 0) u.add(this.lastRoundLoser);
    if (m === 'ball' && s[0] !== s[1]) u.add(s[0] < s[1] ? 0 : 1);
    if (m === 'core' && Math.abs(s[0] - s[1]) >= 25) u.add(s[0] < s[1] ? 0 : 1);
    if (m === 'showdown') {
      const alive = this.players.filter((p) => p.alive);
      if (alive.length > 1) {
        const max = Math.max(...alive.map((p) => p.cubes));
        for (const p of alive) if (max - p.cubes >= 3) u.add(p.team);
      }
    }
    const key = [...u].join() + (m === 'ball' ? ':' + Math.abs(s[0] - s[1]) : '');
    this.underdog = u;
    if (key !== this.underdogKey && u.size) this.emit({ e: 'underdog', teams: [...u], pct: m === 'ball' ? Math.round(this.ballBoost([...u][0]) * 100) : 0 });
    this.underdogKey = key;
  }

  // No match ends in a draw. When the clock runs out level, the mode goes to sudden-death overtime:
  // the first team to get ahead by the mode's own rule wins. If a whole minute of overtime passes
  // with nothing between them, the team that dealt more damage in the match takes it.
  settle(lead, dt, reason, otReason) {
    if (lead >= 0) return this.finish(lead, this.overtime ? otReason : reason);
    if (!this.overtime) { this.overtime = 0.001; this.emit({ e: 'overtime' }); }
    this.overtime += dt;
    if (this.overtime > RULES.overtimeMax) this.finish(this.tieBreak([0, 1]), 'dealt more damage (overtime ran out)');
  }
  // among sides that are exactly level: most damage dealt, then fewest knockouts suffered, then a coin toss
  tieBreak(teams) {
    const stat = (t, f) => this.players.reduce((s, p) => s + (p.team === t ? f(p) : 0), 0);
    let best = [];
    let bk = null;
    for (const t of teams) {
      const k = [stat(t, (p) => p.damage), -stat(t, (p) => p.deaths)];
      const c = bk ? (k[0] - bk[0] || k[1] - bk[1]) : 1;
      if (c > 0) { best = [t]; bk = k; } else if (c === 0) best.push(t);
    }
    return best[Math.floor(Math.random() * best.length)];
  }

  finish(winner, reason) {
    if (this.over) return;
    if (winner == null || winner < 0) winner = this.tieBreak([...new Set(this.players.map((p) => p.team))]); // safety net: never a draw
    this.over = { winner, reason, t: this.time };
    this.emit({ e: 'over', winner });
  }

  byId(id) { for (const p of this.players) if (p.id === id) return p; return null; }
}
