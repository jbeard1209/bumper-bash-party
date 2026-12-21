// Match rules, damage, scoring, catch-up boosts, pickups and respawns.
// The host's copy of the game is the "real" one; guests mirror it.
import { CELL, rayMap, canSee, groundAt } from './maps.js';
import { newBody, stepBody, eyeHeight, R, leanOffset } from './physics.js';
import { WEAPONS, LADDER, falloff, SWAP_TIME, NADE, DASH, STREAKS } from './weapons.js';
import { thinkBot, newBrain, STYLE_IDS } from './bots.js';

// Siege-like pace: sprint is only a little faster than walking (4.8 -> 6.0 m/s)
export const SPRINT_MUL = 1.25;
// Defuse round timings (seconds)
export const ROUND = { time: 120, prep: 4, plant: 3, defuse: 8, fuse: 30, after: 4 };
// after anyone spawns, enemies may not spawn near them (or near where they appeared) for this long
export const SPAWN_GUARD_T = 20, SPAWN_GUARD_R = 26, SPAWN_BACK_R = 65;

export const MODES = {
  frenzy: { name: 'Frenzy', blurb: 'Everyone for themselves. First to the kill target wins.', goal: 25 },
  ladder: { name: 'Weapon Ladder', blurb: 'Every 2 kills swaps your gun. First through all 5 wins.', goal: LADDER.length * 2 },
  hill: { name: 'Hill Hold', blurb: 'Stand in the zone alone to score. It moves every 40s.', goal: 75 },
  squad: { name: 'Squad Clash', blurb: 'Two teams. Humans team up by default.', goal: 30, teams: true },
  defuse: { name: 'Defuse', blurb: 'Siege-style rounds, one life each. Plant the charge or stop it. First to 4.', goal: 4, teams: true, rounds: true },
  showdown: { name: 'Showdown', blurb: 'Last one standing. One life each round and the storm closes in. First to 3 round wins.', goal: 3, br: true },
  siege: { name: 'Bot Siege', blurb: 'Co-op: survive 10 waves of bots together. They get bigger and smarter.', goal: 10, teams: true, coop: true },
};

// Kill cam (see your knockout through the other player's eyes): only where you have one life per round,
// so it never keeps you out of a match you could be back in (the person's rule, Dec 20).
export const hasKillCam = (mode) => { const m = MODES[mode]; return !!m && !!(m.br || m.rounds) && !m.coop; };

// Bounty: a streak makes you worth more. Two kills in a row and you carry a gold star badge everyone can
// see; it grows every two kills. Whoever takes you down claims it (extra points, or a heal in Showdown).
export const BOUNTY_MODES = { frenzy: 1, squad: 1, hill: 1, ladder: 1, showdown: 1 };
export const bountyOf = (p) => { const s = p.streak || 0; return s < 2 ? 1 : Math.min(5, 1 + Math.floor(s / 2)); };
// Showdown storm (seconds after the round starts / metres)
export const STORM = { start: 20, end: 95, rEnd: 7, creep: 0.3, tick: 0.5, dmg: 8, ramp: 4 };

export const PLAYER_COLORS = ['#ffcc33', '#33d1ff', '#ff5d8f', '#7dff6a', '#b28dff', '#ff8a3d', '#4df0d0', '#ff4d5e', '#f6f6f6', '#3d8bff'];
export const TEAM_COLORS = ['#3d8bff', '#ff4d5e'];
export const TEAM_NAMES = ['Blue', 'Red'];
const BOT_NAMES = ['Viper', 'Ghost', 'Havoc', 'Rook', 'Nomad', 'Specter', 'Bishop', 'Raven', 'Atlas', 'Kilo', 'Sable', 'Echo'];

// an assist needs this much damage on the victim, dealt within this many seconds of the knockout
export const ASSIST = { dmg: 25, window: 8 };
export const PING = { time: 5, cooldown: 1.5 };
const CALL_GAP = 6;
const DANGER_T = 12; // seconds a bot keeps avoiding the sight lines of a spot that knocked it (or a teammate) out
export const SPAWN_SHIELD = 3; // seconds of spawn protection (ends early if you shoot)
const RESPAWN = 3.0, REGEN_DELAY = 4.5, REGEN_RATE = 18;
const PICKUP_RESPAWN = { health: 14, overdrive: 35 };

// Face the action: toward where the enemies are (the middle of the arena if there are none), unless a
// wall is right there: then turn to the most open view leaning that way, so nobody appears staring
// into a wall or with their back to the fight.
export function spawnYaw(map, c, focus = null) {
  const fx = focus ? focus.x : map.width / 2, fz = focus ? focus.z : map.depth / 2;
  const mid = Math.atan2(-(fx - c.x), -(fz - c.z)), y = c.y + 1.6;
  const open = (a) => rayMap(map, c.x, y, c.z, -Math.sin(a), 0, -Math.cos(a), 30).d;
  if (open(mid) >= 14) return mid;
  let best = mid, bestS = -1e9;
  for (let i = 0; i < 24; i++) {
    const a = mid + (i / 24) * Math.PI * 2, sc = open(a) + 8 * Math.cos(a - mid);
    if (sc > bestS) { bestS = sc; best = a; }
  }
  return best;
}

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
    this.timeLimit = this.mode.rounds || this.mode.br ? 1e9 : settings.timeLimit || 480; // Defuse and Showdown run on rounds, not a clock
    this.bountyOn = !!BOUNTY_MODES[settings.mode] && settings.bounty !== false;
    this.over = false;
    this.teamScore = [0, 0];
    this.pickups = map.pickups.map((p) => ({ ...p, up: true, t: 0 }));
    this.hillIdx = 0; this.hillT = 40; this.hillOwner = null;
    this.events = [];
    this.nextId = 1;
    this.countdown = 3;
    this.nadeList = [];
    this.nadeId = 1;
    // Bot Siege (co-op waves)
    this.wave = 0; this.waveT = 5; this.waveLeft = 0; this.lostT = 0; this.lives = 5;
    if (this.mode.coop) this.timeLimit = 1e9;
  }

  emit(e) { this.events.push(e); this.onEvent(e); }

  // bot temperament: the lobby's pick, or a mix (cautious, tactical and aggressive in turn, shuffled per match)
  pickStyle() {
    const st = this.s.botStyle;
    if (STYLE_IDS.includes(st)) return st;
    if (!this.styleBag || !this.styleBag.length) this.styleBag = [...STYLE_IDS].sort(() => Math.random() - 0.5);
    return this.styleBag.pop();
  }

  // bot skill: the lobby's level, or with 'mixed' an even spread from Rookie to Elite
  pickLevel() {
    if (this.s.difficulty !== 'mixed') return this.s.difficulty;
    if (!this.levelBag || !this.levelBag.length) this.levelBag = ['rookie', 'chill', 'normal', 'sharp', 'elite'].sort(() => Math.random() - 0.5);
    return this.levelBag.pop();
  }

  addPlayer({ id, name, kind, loadout, team, style }) {
    const p = {
      id: id ?? this.nextId++, name, kind, alive: false, hp: 100,
      body: newBody(0, 0, 0), x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, crouch: false,
      loadout: loadout || 'rifle', weapon: loadout || 'rifle', ammo: 0, reloadT: 0, fireCd: 0, triggerWas: false,
      score: 0, kills: 0, deaths: 0, streak: 0, rung: 0, rungKills: 0, hillPts: 0,
      respawnT: 0.5, dmg: 0, assists: 0, markT: 0, markTeam: -1, pingCd: 0, overdriveT: 0, lastHurtT: -99, tier: 0, leader: false,
      color: '#fff', team: team ?? -1, lastAttacker: null, spawnShield: 0,
      slots: [loadout || 'rifle', 'pistol'], slot: 0, mags: {}, nades: NADE.count, dashCd: 0, shield: 0,
      radarT: 0, pingT: 0, life: 0, level: 1,
    };
    if (typeof p.id === 'number' && p.id >= this.nextId) this.nextId = p.id + 1;
    if (kind === 'bot') { p.style = style || this.pickStyle(); p.skill = this.pickLevel(); p.brain = newBrain(p.skill, p.style); }
    this.players.push(p);
    this.assignColors();
    return p;
  }

  removePlayer(id) {
    this.players = this.players.filter((p) => p.id !== id);
    this.assignColors();
  }

  fillBots(total) {
    if (this.mode.coop) { this.balanceTeams(); return; } // Bot Siege spawns its own waves
    // team modes always get even teams: an odd total (5 bots watched, or you + 4 bots) gets one more bot, not a 3v2
    if (this.mode.teams && total % 2 && total < 10) total++;
    const humans = this.players.filter((p) => p.kind !== 'bot').length;
    let want = Math.max(0, Math.min(10, total) - humans);
    const bots = this.players.filter((p) => p.kind === 'bot');
    while (bots.length > want) { const b = bots.pop(); this.removePlayer(b.id); }
    let k = bots.length;
    const LO = ['rifle', 'smg', 'scatter', 'rail', 'cannon', 'rifle', 'smg', 'rifle', 'scatter', 'cannon'];
    while (k < want) {
      const used = new Set(this.players.map((p) => p.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot' + k;
      // team modes: bots join the teams in turn, so hand the guns out in pairs and both teams get the same set
      this.addPlayer({ name, kind: 'bot', loadout: LO[(this.mode.teams ? k >> 1 : k) % LO.length] });
      k++;
    }
    this.balanceTeams();
  }

  balanceTeams() {
    if (!this.mode.teams) { this.players.forEach((p) => { p.team = -1; }); this.assignColors(); return; }
    const humans = this.players.filter((p) => p.kind !== 'bot');
    const bots = this.players.filter((p) => p.kind === 'bot');
    const count = [0, 0];
    humans.forEach((p, i) => { p.team = this.s.sameTeam || this.mode.coop ? 0 : i % 2; count[p.team]++; });
    if (this.mode.coop) { bots.forEach((p) => { p.team = 1; }); this.assignColors(); return; }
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
  // Pick a spawn away from enemies and out of their sight, so nobody spawns straight into a fight.
  // Candidates are scored by distance to the nearest enemy, minus heavy penalties for every enemy
  // who can see the spot (more if they are looking toward it); one of the best few is chosen.
  // Squad Clash: each team has its own end of the arena (the two ends are mirror images, so it is even).
  // Blue comes back at one end and Red at the other, on the best hidden spot in that end, so you always
  // know which way the enemy comes from and nobody appears behind you.
  teamSide(p) {
    if (!this.mode.teams || this.mode.rounds || this.mode.coop || !(p.team === 0 || p.team === 1)) return null;
    const map = this.map;
    if (!map.sides) {
      const alongX = map.width > map.depth, len = alongX ? map.width : map.depth;
      for (let band = 0.24; band <= 0.45 && !map.sides; band += 0.07) {
        const a = map.spawns.filter((c) => (alongX ? c.x : c.z) < len * band), b = map.spawns.filter((c) => (alongX ? c.x : c.z) > len * (1 - band));
        if ((a.length >= 14 && b.length >= 14) || band > 0.38) map.sides = [a, b];
      }
    }
    const list = map.sides[p.team];
    return list && list.length >= 4 ? list : null;
  }

  spawnPoint(p) {
    if (this.mode.rounds && this.round) return this.roundSpawn(p);
    if (this.mode.br && this.sdRound) return this.sdSpawn();
    // Fair spawns: never put someone where a living enemy can already see them (or is about to,
    // from where they're running), and prefer sheltered spots over open corners. Every spawn spot is
    // checked, so the hard rule only bends when the whole arena is covered.
    const map = this.map, side = this.teamSide(p), sided = !!side, sp = side || map.spawns;
    const foes = [], mates = [];
    for (const o of this.players) {
      if (!o.alive || o === p) continue;
      if (this.enemies(p, o)) {
        const b = o.body || {};
        // a person who just spawned: keep enemies out of their back yard (bots don't need it, and guarding
        // every bot would leave nowhere to spawn). simHuman marks a bot standing in for a person in tests.
        const fresh = (o.kind !== 'bot' || o.simHuman) && this.time - (o.spawnT ?? -99) < SPAWN_GUARD_T;
        foes.push({ x: o.x, y: o.y + 1.6, z: o.z, px: o.x + (b.vx || 0) * 1.2, pz: o.z + (b.vz || 0) * 1.2, yaw: o.yaw, fresh, sx: o.spawnX ?? o.x, sz: o.spawnZ ?? o.z, fx: -Math.sin(o.yaw), fz: -Math.cos(o.yaw) });
      } else if (this.mode.teams) mates.push(o);
    }
    // cheap pass: distance and shelter score for every spot, then test sight lines best-first so
    // usually only a handful of rays are cast (respawns must never cause a hitch)
    const good = [], okay = [], late = [];
    for (const c of sp) {
      let minD = 999;
      let guarded = false;
      for (const f of foes) {
        const d = Math.hypot(c.x - f.x, c.z - f.z); if (d < minD) minD = d;
        if (f.fresh && !guarded) {
          // someone who just spawned: no enemy spawns close to them, or anywhere behind them
          // (relative to where they are looking now, and to where they appeared)
          const ds = Math.hypot(c.x - f.sx, c.z - f.sz);
          const behind = (d < SPAWN_BACK_R && (c.x - f.x) * f.fx + (c.z - f.z) * f.fz < 0.2 * d) ||
            (ds < SPAWN_BACK_R && (c.x - f.sx) * f.fx + (c.z - f.sz) * f.fz < 0.2 * ds);
          if (d < SPAWN_GUARD_R || ds < SPAWN_GUARD_R || behind) guarded = true;
        }
      }
      c._g = guarded;
      let m = 0;
      for (const o of mates) if (Math.hypot(c.x - o.x, c.z - o.z) < 25) m++;
      c._s = Math.min(minD, 60) - (c.exp || 0) * 60 + Math.min(m, 2) * 5 + Math.random() * 8;
      // a team with its own end comes back spread along it, not stacked on one spot
      if (sided) for (const o of mates) if (Math.hypot(c.x - o.x, c.z - o.z) < 9) c._s -= 9;
      c._d = minD;
      if (guarded) { if (minD > 18) late.push(c); continue; } // not right behind someone who just spawned
      if (minD > 18 && (c.exp || 0) <= map.expCut) good.push(c);
      else if (minD > 10) okay.push(c);
    }
    const seenBy = (c, full) => {
      const eye = { x: c.x, y: c.y + 1.6, z: c.z }, low = { x: c.x, y: c.y + 0.9, z: c.z };
      let seen = 0;
      for (const f of foes) {
        const dx = c.x - f.x, dz = c.z - f.z, d = Math.hypot(dx, dz);
        if (d > 90) continue;
        if (canSee(map, f, eye) || canSee(map, f, low)) {
          const facing = Math.cos(Math.atan2(-dx, -dz) - f.yaw) > 0.5;
          seen += (facing ? 2 : 1) * (d < 35 ? 1.5 : 1);
        } else if (Math.hypot(c.x - f.px, c.z - f.pz) < 90 && canSee(map, { x: f.px, y: f.y, z: f.pz }, eye)) seen += 0.5;
        if (seen && !full) return seen;
      }
      return seen;
    };
    const byScore = (a, b) => b._s - a._s;
    for (const list of [good.sort(byScore), okay.sort(byScore), late.sort(byScore)]) {
      for (let k = 0; k < list.length && k < 100; k++) if (!seenBy(list[k], false)) return list[k];
    }
    // the whole arena is covered: least-bad spot among a sample
    let best = null, bestS = -1e9;
    for (let k = 0; k < 60; k++) {
      const c = sp[(Math.random() * sp.length) | 0];
      let near = 0;
      for (const f of foes) if (Math.hypot(c.x - f.x, c.z - f.z) < 26) near++;
      const s = c._s - seenBy(c, true) * 40 - near * 10 - (c._d < 18 ? 30 : 0) - (c._g ? 60 : 0);
      if (s > bestS) { bestS = s; best = c; }
    }
    return best || sp[0];
  }

  // where the fight is for this player: the middle of the living enemies (not the nearest one, which
  // would point straight at somebody), or null when nobody is up
  actionSpot(p) {
    let x = 0, z = 0, n = 0;
    for (const o of this.players) if (o !== p && o.alive && this.enemies(p, o)) { x += o.x; z += o.z; n++; }
    return n ? { x: x / n, z: z / n } : null;
  }

  respawn(p) {
    const c = this.spawnPoint(p);
    p.body = newBody(c.x, c.y, c.z);
    p.x = c.x; p.y = c.y; p.z = c.z;
    p.yaw = spawnYaw(this.map, c, this.actionSpot(p));
    p.pitch = 0;
    p.alive = true; p.hp = 100; p.spawnShield = SPAWN_SHIELD;
    p.spawnT = this.time; p.spawnX = c.x; p.spawnZ = c.z;
    p.weapon = this.s.mode === 'ladder' ? LADDER[Math.min(p.rung, LADDER.length - 1)] : p.loadout;
    p.slots = this.s.mode === 'ladder' ? [p.weapon] : [p.weapon, 'pistol'];
    p.slot = 0; p.mags = {};
    p.ammo = WEAPONS[p.weapon].mag; p.reloadT = 0; p.fireCd = 0.2;
    p.nades = NADE.count; p.dashCd = 0; p.shield = 0; p.radarT = 0;
    p.life = (p.life || 0) + 1;
    if (p.tx !== undefined) { p.tx = p.x; p.ty = p.y; p.tz = p.z; }
    if (p.brain) p.brain.reset = true;
    this.emit({ e: 'spawn', id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, w: p.weapon, life: p.life });
  }

  // --------------------------------------------------------------- per frame (host)
  update(dt, localInputs) {
    this.time += dt;
    if (this.countdown > 0) this.countdown -= dt;
    if (this.mode.rounds && this.authority) this.updateRounds(dt);
    if (this.mode.br) this.updateShowdown(dt);
    this.updateTiers();
    for (const p of this.players) {
      p.fireCd = Math.max(0, p.fireCd - dt);
      p.spawnShield = Math.max(0, p.spawnShield - dt);
      p.overdriveT = Math.max(0, p.overdriveT - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);
      p.radarT = Math.max(0, p.radarT - dt);
      p.pingT = Math.max(0, p.pingT - dt);
      if (p.markT > 0) p.markT = Math.max(0, p.markT - dt);
      if (p.pingCd > 0) p.pingCd = Math.max(0, p.pingCd - dt);
      if (!p.alive) {
        if (this.authority && !this.over && !(this.mode.coop && p.kind === 'bot') && !this.mode.rounds && !this.mode.br) { // Defuse, Showdown: one life per round
          p.respawnT -= dt;
          if (p.respawnT <= 0) this.respawn(p);
        }
        continue;
      }
      if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) p.ammo = WEAPONS[p.weapon].mag; }
      if (this.authority && this.time - p.lastHurtT > REGEN_DELAY && p.hp < 100) p.hp = Math.min(100, p.hp + REGEN_RATE * dt);
      if (p.kind === 'bot' && this.authority) {
        const inp = this.countdown > 0 || this.over ? { wishX: 0, wishZ: 0 } : p.dummy ? p.dummy(this, p, dt) : thinkBot(this, p, dt); // dummy: the tutorial's Target Bot
        this.movePlayer(p, inp, dt);
        if (inp.swap !== undefined && inp.swap !== p.slot) this.swapWeapon(p, inp.swap);
        if (inp.fire && this.countdown <= 0) this.tryFire(p, true, inp.aimErr || 0, true);
        if (inp.reload) this.startReload(p);
        if (inp.nadeVel && this.countdown <= 0) this.throwNade(p, inp.nadeVel);
        if (inp.dash && this.countdown <= 0) this.tryDash(p, inp.wishX, inp.wishZ);
      } else if (p.kind === 'local' && localInputs) {
        // local human is moved by main.js (so the camera is perfectly smooth)
      }
    }
    if (this.authority) this.footstepsHeard(dt);
    this.updateNades(dt);
    if (this.authority) {
      this.updatePickups(dt);
      this.updateMode(dt);
    }
  }

  // bots hear footsteps: a sprint carries ~26 m, a walk ~12 m, a crouch-walk makes no noise at all
  footstepsHeard(dt) {
    this.stepT = (this.stepT || 0) - dt;
    if (this.stepT > 0) return;
    this.stepT = 0.4;
    for (const p of this.players) {
      if (!p.alive || !p.body || !p.body.grounded || p.crouch) continue;
      const sp = Math.hypot(p.body.vx || p.vx || 0, p.body.vz || p.vz || 0); // guests: their reported velocity
      const range = sp > 5.4 ? 26 : sp > 2.5 ? 12 : 0;
      if (!range) continue;
      for (const o of this.players) {
        if (!o.brain || o === p || !o.alive || !this.enemies(o, p)) continue;
        if (Math.hypot(o.x - p.x, o.z - p.z) < range) o.brain.seen.set(p.id, { x: p.x, y: p.y, z: p.z, t: this.time, heard: true });
      }
    }
  }

  // --------------------------------------------------------------- sidearm, dash, grenades
  swapWeapon(p, slot) {
    if (!p.alive || slot === p.slot || !p.slots[slot]) return false;
    p.mags[p.weapon] = p.reloadT > 0 ? p.ammo : p.ammo;
    p.slot = slot; p.weapon = p.slots[slot];
    const m = p.mags[p.weapon];
    p.ammo = m === undefined ? WEAPONS[p.weapon].mag : m;
    p.reloadT = 0; p.fireCd = SWAP_TIME;
    if (p.ammo <= 0) this.startReload(p);
    return true;
  }

  tryDash(p, dx, dz) {
    if (!p.alive || p.dashCd > 0) return false;
    let l = Math.hypot(dx, dz);
    if (l < 0.1) { dx = -Math.sin(p.yaw); dz = -Math.cos(p.yaw); l = 1; }
    dx /= l; dz /= l;
    const b = p.body;
    const along = b.vx * dx + b.vz * dz;
    const add = Math.max(0, DASH.speed - Math.max(0, along));
    b.vx += dx * add; b.vz += dz * add;
    if (b.grounded) { b.vy = DASH.up; b.grounded = false; }
    p.dashCd = DASH.cd;
    this.emit({ e: 'dash', id: p.id });
    return true;
  }

  // throw from the eyes along the view (players) or with a given velocity (bots, guests)
  throwNade(p, vel, from) {
    if (!p.alive || p.nades <= 0) return null;
    p.nades--;
    const ey = p.y + eyeHeight(p.body);
    if (!vel) {
      const cy = Math.cos(p.pitch);
      const fx = -Math.sin(p.yaw) * cy, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cy;
      vel = [fx * 17 + p.body.vx * 0.4, fy * 17 + 3.5, fz * 17 + p.body.vz * 0.4];
    }
    const pos = from || [p.x - Math.sin(p.yaw) * 0.4, ey - 0.1, p.z - Math.cos(p.yaw) * 0.4];
    if (!this.authority) return { pos, vel }; // the host spawns the real one
    return this.spawnNade(p, pos, vel);
  }

  spawnNade(p, pos, vel, id) {
    const n = { id: id ?? this.nadeId++, owner: p.id, x: pos[0], y: pos[1], z: pos[2], vx: vel[0], vy: vel[1], vz: vel[2], t: 0 };
    this.nadeList.push(n);
    if (this.authority) this.emit({ e: 'nade', id: n.id, owner: p.id, pos: pos.map(r2), vel: vel.map(r2) });
    return n;
  }

  updateNades(dt) {
    const map = this.map;
    for (const n of this.nadeList) {
      n.t += dt;
      // a few small steps so fast grenades don't pass through thin walls
      for (let k = 0; k < 3; k++) {
        const h = dt / 3;
        n.vy -= NADE.grav * h;
        const nx = n.x + n.vx * h, ny = n.y + n.vy * h, nz = n.z + n.vz * h;
        const g = groundAt(map, nx, nz, 0.12);
        if (ny - 0.12 < g) {
          const before = groundAt(map, n.x, n.z, 0.12);
          if (n.y - 0.12 >= before - 0.01 && g - (n.y - 0.12) < 0.6) {
            // landed on top: bounce up
            if (n.hitT === undefined) n.hitT = n.t;
            n.y = g + 0.12; n.vy = Math.abs(n.vy) * 0.38; n.vx *= 0.72; n.vz *= 0.72;
            if (n.vy < 1) n.vy = 0;
            n.x = nx; n.z = nz;
          } else {
            // hit a wall side: work out which axis
            if (n.hitT === undefined) n.hitT = n.t;
            if (groundAt(map, nx, n.z, 0.12) > n.y - 0.12) n.vx = -n.vx * 0.5;
            if (groundAt(map, n.x, nz, 0.12) > n.y - 0.12) n.vz = -n.vz * 0.5;
            n.y = ny;
          }
        } else { n.x = nx; n.y = ny; n.z = nz; }
      }
      // the fuse starts when it first touches something, so it bursts where it was thrown to
      const due = n.t >= NADE.maxFuse || (n.hitT !== undefined && n.t - n.hitT >= NADE.fuse);
      if (due && this.authority && !n.done) { n.done = true; this.explode(n); }
      if (n.t >= NADE.maxFuse + 1) n.done = true;
    }
    this.nadeList = this.nadeList.filter((n) => !n.done);
  }

  explode(n) {
    const att = this.byId(n.owner);
    this.emit({ e: 'boom', id: n.id, owner: n.owner, x: r2(n.x), y: r2(n.y), z: r2(n.z) });
    for (const p of this.players) {
      if (!p.alive) continue;
      const cx = p.x, cy = p.y + 0.9, cz = p.z;
      const d = Math.hypot(cx - n.x, cy - n.y, cz - n.z);
      if (d > NADE.radius) continue;
      if (!canSee(this.map, { x: n.x, y: n.y + 0.3, z: n.z }, { x: cx, y: cy, z: cz }) && !canSee(this.map, { x: n.x, y: n.y + 0.3, z: n.z }, { x: cx, y: p.y + 1.6, z: cz })) continue;
      const k = 1 - d / NADE.radius;
      if (p.kind === 'bot' || p.kind === 'local') knockback(p.body, n, k);
      if (!att) continue;
      if (p === att) { this.damage(att, p, NADE.dmg * k * NADE.selfMul, false, true); continue; }
      if (!this.enemies(att, p)) continue;
      this.damage(att, p, NADE.dmg * (0.25 + 0.75 * k), false, true);
    }
  }

  movePlayer(p, inp, dt) {
    const w = WEAPONS[p.weapon];
    const mul = w.speed * (p.ads ? 0.72 : 1) * (inp.sprint && !p.ads ? SPRINT_MUL : 1) * (1 + 0.05 * p.tier) * (p.overdriveT > 0 ? 1.15 : 1) * (this.countdown > 0 ? 0 : 1) * (Math.abs(p.lean || 0) > 0.3 ? 0.7 : 1); // leaning: careful steps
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
  spreadOf(p, ads) {
    const w = WEAPONS[p.weapon];
    const sp = Math.hypot(p.body.vx, p.body.vz);
    let s = w.spread * (ads ? w.adsSpread ?? 0.5 : 1) + w.moveSpread * Math.min(1, sp / 7) * (ads ? 0.6 : 1);
    if (!p.body.grounded) s += 0.035;
    if (w.scope && !ads) s += w.hipSpread;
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
    p.spawnShield = 0; // shooting ends your spawn protection
    const shot = this.traceShot(p, this.spreadOf(p, scoped) + aimErr);
    if (this.authority) this.applyShot(p, shot);
    if (p.ammo <= 0) this.startReload(p);
    return shot;
  }

  // raycast every pellet against the map and the other players
  traceShot(p, spread) {
    const w = WEAPONS[p.weapon];
    const lo = leanOffset(this.map, p);
    const ex = p.x + lo[0], ey = p.y + eyeHeight(p.body), ez = p.z + lo[1];
    const out = { from: [ex, ey, ez], to: [], hits: [], w: p.weapon };
    const heads = new Map(); // where each target's head is (leaning moves it)
    for (const o of this.players) if (o.alive && o !== p) heads.set(o, leanOffset(this.map, o));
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
        const bodyTop = o.y + 1.5 * k2;
        const tb = rayBox(ex, ey, ez, dx, dy, dz, o.x - 0.38, o.y, o.z - 0.38, o.x + 0.38, bodyTop, o.z + 0.38);
        const [hx, hz] = heads.get(o) || [0, 0];
        const th = rayBox(ex, ey, ez, dx, dy, dz, o.x + hx - 0.24, bodyTop, o.z + hz - 0.24, o.x + hx + 0.24, bodyTop + 0.36 * k2 + 0.06, o.z + hz + 0.24);
        // leaning: the shoulders and chest follow the head out past the corner
        const ts = hx || hz ? rayBox(ex, ey, ez, dx, dy, dz, o.x + hx * 0.6 - 0.3, bodyTop - 0.45 * k2, o.z + hz * 0.6 - 0.3, o.x + hx * 0.6 + 0.3, bodyTop, o.z + hz * 0.6 + 0.3) : null;
        if (ts !== null && ts < best) { best = ts; hit = o; head = false; }
        if (th !== null && th < best) { best = th; hit = o; head = true; }
        if (tb !== null && tb < best) { best = tb; hit = o; head = false; }
      }
      out.to.push(hit || !wall.n ? [ex + dx * best, ey + dy * best, ez + dz * best, hit ? 1 : 0] : [ex + dx * best, ey + dy * best, ez + dz * best, 2, ...wall.n]);
      if (hit) out.hits.push({ id: hit.id, head, dist: best });
    }
    return out;
  }

  // turn hits into damage (host only)
  applyShot(p, shot) {
    const w = WEAPONS[shot.w] || WEAPONS[p.weapon];
    this.emit({ e: 'shot', id: p.id, from: shot.from, to: shot.to, w: shot.w });
    p.pingT = 1.6;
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

  damage(att, vic, dmg, head, nade = false) {
    if (!vic.alive || this.over || this.countdown > 0) return;
    if (vic.spawnShield > 0) return; // spawn protection: no damage at all
    if (att !== vic) {
      dmg *= 1 + 0.15 * att.tier;                // underdogs hit harder
      if (this.mode.coop && att.kind === 'bot') dmg *= Math.min(1, 0.55 + 0.05 * this.wave); // early waves hit softer
      if (att.overdriveT > 0) dmg *= 1.25;
    }
    dmg = Math.round(dmg);
    if (dmg <= 0) return;
    // damage dealt to enemies is a stat of its own (never more than the health and armour that was there)
    if (att !== vic && this.enemies(att, vic)) {
      const dealt = Math.min(dmg, Math.max(0, vic.hp) + (vic.shield || 0));
      att.dmg = (att.dmg || 0) + dealt;
      // who hurt this player during this life, for assists
      const hb = vic.hurtBy || (vic.hurtBy = {}); const h = hb[att.id] || (hb[att.id] = { d: 0, t: 0 }); h.d += dealt; h.t = this.time;
    }
    let rest = dmg;
    if (vic.shield > 0) { const a = Math.min(vic.shield, rest); vic.shield -= a; rest -= a; }
    vic.hp -= rest; vic.lastHurtT = this.time; vic.lastAttacker = att.id;
    if (nade && att === vic) { if (vic.hp <= 0) this.killed(vic, null, false, true); return; }
    if (vic.brain) vic.brain.hurtBy(att, this.time);
    if (this.mode.teams && att !== vic) teamCall(this, vic, att, 26, 0.55); // a teammate under fire nearby: good bots turn to help
    this.emit({ e: 'hit', att: att.id, vic: vic.id, dmg, head, nade, x: vic.x, y: vic.y + 1.2, z: vic.z });
    if (vic.hp <= 0) this.killed(vic, att, head, false, nade);
  }

  killed(vic, att, head, selfNade = false, nade = false) {
    if (!vic.alive) return;
    const worth = this.bountyOn ? bountyOf(vic) : 1; // read before the streak resets
    vic.alive = false; vic.hp = 0; vic.deaths++; vic.streak = 0;
    vic.respawnT = Math.max(1.4, RESPAWN - 0.6 * vic.tier);
    if (this.mode.coop && vic.kind !== 'bot') { this.lives--; vic.respawnT = this.lives >= 0 ? 4 : 1e9; } // shared team lives
    if (this.mode.teams && att && att !== vic) teamCall(this, vic, att, 45, 0.3, true); // the team knows where a teammate went down from
    // ...and the bot who just went down remembers the angle that got them, like anyone would
    if (att && att !== vic && vic.brain && vic.brain.iq >= 0.3) vic.brain.danger = { x: att.x, y: att.y, z: att.z, until: this.time + DANGER_T };
    // assists: anyone else who did real damage to them shortly before the knockout (teammates of the
    // finisher in team modes, anyone in free-for-all)
    if (att && att !== vic && vic.hurtBy) for (const id in vic.hurtBy) {
      const h = vic.hurtBy[id], o = this.byId(+id);
      if (!o || o === att || o === vic || h.d < ASSIST.dmg || this.time - h.t > ASSIST.window) continue;
      if (this.mode.teams && o.team !== att.team) continue;
      o.assists = (o.assists || 0) + 1;
      this.emit({ e: 'assist', id: o.id, vic: vic.id });
    }
    vic.hurtBy = null; vic.markT = 0;
    let bounty = 0;
    if (att && att !== vic) {
      const before = this.bountyOn ? bountyOf(att) : 1;
      att.kills++; att.streak++;
      if (this.bountyOn && bountyOf(att) > before) this.emit({ e: 'bountyUp', id: att.id, n: bountyOf(att) });
      const reward = STREAKS[att.streak];
      if (reward) {
        if (reward === 'radar') att.radarT = 12;
        if (reward === 'shield') att.shield = 50;
        if (reward === 'hyper') att.overdriveT = 12;
        this.emit({ e: 'streak', id: att.id, kind: reward, n: att.streak });
      }
      bounty = worth > 1 ? worth : 0;
      if (this.s.mode === 'frenzy') att.score += worth;
      if (this.s.mode === 'squad') { att.score += worth; if (att.team >= 0) this.teamScore[att.team] += worth; }
      if (this.mode.br) { // Showdown: every knockout patches you up; a bounty heals fully and adds armour
        att.hp = bounty ? 100 : Math.min(100, att.hp + 35);
        if (bounty) att.shield = Math.max(att.shield, Math.min(50, 25 * (bounty - 1)));
      }
      if (this.s.mode === 'hill' && bounty) att.hillPts += 5 * (bounty - 1);
      if (this.s.mode === 'defuse') att.score++; // rounds, not kills, win Defuse
      if (this.s.mode === 'siege' && att.kind !== 'bot') att.score++;
      if (this.s.mode === 'ladder') {
        att.rungKills += bounty ? 2 : 1; // a bounty moves you straight to the next gun
        if (att.rungKills >= 2) {
          att.rungKills = 0; att.rung++;
          if (att.rung < LADDER.length) { att.weapon = LADDER[att.rung]; att.ammo = WEAPONS[att.weapon].mag; att.reloadT = 0; this.emit({ e: 'rung', id: att.id, w: att.weapon }); }
        }
        att.score = att.rung * 2 + att.rungKills;
      }
      if (this.s.mode === 'hill') att.score = Math.floor(att.hillPts);
    }
    this.emit({ e: 'kill', att: att ? att.id : null, vic: vic.id, head, w: att ? (nade ? 'nade' : att.weapon) : null, self: selfNade, bounty, streak: att ? att.streak : 0, x: vic.x, y: vic.y, z: vic.z });
  }

  // catch-up: work out who's behind and by how much
  updateTiers() {
    const scoreOf = (p) => this.mode.teams ? this.teamScore[p.team] || 0 : p.score;
    const unit = this.s.mode === 'hill' ? 15 : this.s.mode === 'ladder' ? 2 : this.mode.br ? 1 : 3;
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

  // ------------------------------------------------------------- Showdown (last one standing)
  // Everyone for themselves with one life per round. A storm circle starts outside the arena, shrinks
  // toward a random spot near the middle, then creeps shut so every round ends. Outside it you lose
  // health fast. Last one standing wins the round; first to 3 round wins takes the match.
  startShowdown() {
    this.sdRound = (this.sdRound || 0) + 1;
    this.sdEndT = 0; this.sdT = 0; this.stormT = 0; this.taken = [];
    const map = this.map, cx = map.width / 2, cz = map.depth / 2;
    const mid = map.spawns.filter((c) => Math.abs(c.x - cx) < map.width * 0.17 && Math.abs(c.z - cz) < map.depth * 0.17);
    const c = mid.length ? mid[(Math.random() * mid.length) | 0] : { x: cx, z: cz, y: 0 };
    const r0 = Math.hypot(map.width, map.depth) / 2 + Math.hypot(c.x - cx, c.z - cz) + 2;
    this.storm = { x: c.x, z: c.z, y: c.y, r: r0, r0, r1: STORM.rEnd };
    for (const p of this.players) { p.alive = false; p.hp = 100; p.streak = 0; }
    const order = [...this.players].sort(() => Math.random() - 0.5);
    for (const p of order) this.respawn(p);
    this.countdown = this.sdRound === 1 ? Math.max(this.countdown, 3) : 3;
    this.emit({ e: 'sdRound', n: this.sdRound });
  }
  // spread out: each spot as far as possible from everyone placed so far, preferring sheltered ones
  sdSpawn() {
    const sp = this.map.spawns, cut = this.map.expCut;
    let best = null, bestS = -1e9;
    for (let k = 0; k < 120; k++) {
      const c = sp[(Math.random() * sp.length) | 0];
      let near = 60;
      for (const t of this.taken) near = Math.min(near, Math.hypot(t.x - c.x, t.z - c.z));
      const s = near - (c.exp > cut ? 6 : 0);
      if (s > bestS) { bestS = s; best = c; }
    }
    best = best || sp[0];
    this.taken.push(best);
    return best;
  }
  stormRadius(t) {
    const S = this.storm;
    if (!S) return 1e9;
    const k = Math.max(0, Math.min(1, (t - STORM.start) / (STORM.end - STORM.start)));
    const r = S.r0 + (S.r1 - S.r0) * k * (2 - k); // eases in to the final size
    return t > STORM.end + 15 ? Math.max(0, S.r1 - (t - STORM.end - 15) * STORM.creep) : r;
  }
  inStorm(p, margin = 0) { const S = this.storm; return !!S && Math.hypot(p.x - S.x, p.z - S.z) > S.r - margin; }
  updateShowdown(dt) {
    if (this.over) return;
    if (!this.authority) { if (this.storm && this.countdown <= 0 && !(this.sdEndT > 0)) { this.sdT += dt; this.storm.r = this.stormRadius(this.sdT); } return; }
    if (!this.sdRound) { if (this.players.length) this.startShowdown(); return; }
    if (this.sdEndT > 0) { this.sdEndT -= dt; if (this.sdEndT <= 0) this.startShowdown(); return; }
    if (this.countdown > 0) return;
    this.sdT += dt;
    const S = this.storm;
    S.r = this.stormRadius(this.sdT);
    this.stormT -= dt;
    if (this.stormT <= 0) {
      this.stormT = STORM.tick;
      const dps = STORM.dmg + STORM.ramp * Math.floor(Math.max(0, this.sdT - STORM.start) / 25);
      for (const p of this.players) {
        if (!p.alive || !this.inStorm(p)) continue;
        const d = Math.round(dps * STORM.tick);
        p.hp -= d; p.lastHurtT = this.time;
        this.emit({ e: 'hit', att: -1, vic: p.id, dmg: d, storm: 1, x: p.x, y: p.y + 1.2, z: p.z });
        if (p.hp <= 0) this.killed(p, null, false);
      }
    }
    const alive = this.players.filter((p) => p.alive);
    if (alive.length > 1 || this.players.length < 2) return;
    const w = alive[0] || null;
    if (w) w.score++;
    this.emit({ e: 'sdEnd', id: w ? w.id : null, n: this.sdRound });
    if (w && w.score >= this.goal) { this.over = true; this.emit({ e: 'end', id: w.id }); return; }
    this.sdEndT = 4;
  }

  currentHill() { return this.s.mode === 'hill' || this.s.mode === 'defuse' ? this.map.hills[this.hillIdx % this.map.hills.length] : null; }

  // ------------------------------------------------------------- Defuse (Siege-style rounds)
  // One life per round. The attacking team plants a charge by standing in the site (4 s, no
  // defender inside); defenders win by running out the clock, wiping the attackers before a plant,
  // or defusing (6 s in the site, no attacker inside). Teams swap sides every round. First to 4.
  // where a bot should be in Defuse: the side that has to get onto the site goes to it; the side
  // guarding it spreads out to a spot overlooking it (not all stacked inside, which made pushes hopeless)
  botHill(p) {
    if (this.mode.br) {
      // Showdown: head for the safe circle when outside it, or when the storm will reach you soon
      const S = this.storm;
      if (!S || this.sdEndT > 0) return null;
      const soon = Math.min(S.r, this.stormRadius(this.sdT + 10));
      if (Math.hypot(p.x - S.x, p.z - S.z) < soon - 5) return null;
      return { x: S.x, y: S.y, z: S.z, r: Math.max(4, soon * 0.6) };
    }
    const site = this.currentHill();
    if (!this.mode.rounds || !site) return site;
    const guarding = (p.team === this.attack) === !!this.planted;
    if (!guarding) return site;
    if (!p._guard || p._guard.key !== this.round * 2 + (this.planted ? 1 : 0)) {
      const a = (p.id * 2.39) % (Math.PI * 2), R = this.planted ? site.r * 0.6 : site.r + 7; // after a plant, attackers sit on the charge
      const tx = site.x + Math.cos(a) * R, tz = site.z + Math.sin(a) * R;
      let best = null, bd = 1e9;
      for (const c of this.map.spawns) { const d = Math.hypot(c.x - tx, c.z - tz); if (d < bd) { bd = d; best = c; } }
      p._guard = { key: this.round * 2 + (this.planted ? 1 : 0), spot: { x: best.x, y: best.y, z: best.z, r: 2.5 } };
    }
    return p._guard.spot;
  }
  // Squad orders: a human tells the bots on their team to follow them, hold where they are, or go
  // play the objective again. Team modes only.
  // Ping: a player marks an enemy they can see for the team. The enemy shows through walls to that team
  // for a few seconds, and every bot teammate learns where they are and turns on them.
  pingEnemy(p, o) {
    if (!p || !o || !p.alive || !o.alive || !this.enemies(p, o) || p.pingCd > 0 || this.over) return false;
    p.pingCd = PING.cooldown;
    o.markT = PING.time; o.markTeam = this.mode.teams ? p.team : -1; o.pingT = Math.max(o.pingT, PING.time);
    let n = 0;
    if (this.mode.teams) for (const m of this.players) {
      if (m === p || !m.alive || !m.brain || m.team !== p.team) continue;
      m.brain.seen.set(o.id, { x: o.x, y: o.y, z: o.z, t: this.time, call: true, ping: true }); n++;
    }
    this.emit({ e: 'ping', id: p.id, vic: o.id, n });
    return true;
  }
  // a bot tells its team it has spotted someone (at most one call per team every few seconds, so it never spams)
  botCall(p, o) {
    if (!this.mode.teams || !(p.team >= 0)) return;
    const ct = this.callT || (this.callT = [-99, -99]);
    if (this.time - ct[p.team] < CALL_GAP) return;
    ct[p.team] = this.time;
    this.emit({ e: 'call', id: p.id, vic: o.id, x: r2(o.x), z: r2(o.z) });
  }

  setOrder(leader, kind) {
    if (!this.mode.teams || !leader) return;
    let n = 0;
    for (const b of this.players) {
      if (b.kind !== 'bot' || b.team !== leader.team) continue;
      b.order = kind === 'follow' ? { kind, id: leader.id } : kind === 'hold' ? { kind, x: b.x, y: b.y, z: b.z } : null;
      n++;
    }
    leader.orderKind = kind || 'go';
    this.emit({ e: 'order', id: leader.id, team: leader.team, k: kind || 'go', n });
  }
  startRound() {
    this.round = (this.round || 0) + 1;
    this.clutch = null;
    for (const b of this.players) if (b.order && b.order.kind === 'hold') b.order = null; // sides swap: old spots mean nothing
    this.attack = (this.round + 1) % 2; // round 1: Blue attacks, then they swap
    const hills = this.map.hills;
    let idx = Math.floor(Math.random() * hills.length);
    if (hills.length > 1 && idx === this.hillIdx && this.round > 1) idx = (idx + 1) % hills.length;
    this.hillIdx = idx;
    this.roundT = ROUND.time; this.plantP = 0; this.defuseP = 0; this.planted = false; this.bombT = 0; this.roundEndT = 0;
    this.roundSpawns = null; this.taken = [];
    for (const p of this.players) { p.alive = false; p.hp = 100; this.respawn(p); }
    this.countdown = this.round === 1 ? Math.max(this.countdown, 3) : ROUND.prep; // everyone frozen while the round sets up
    this.emit({ e: 'round', n: this.round, attack: this.attack, site: idx });
  }
  roundSpawn(p) {
    // attackers start far from the site, defenders near it; teammates spread a few metres apart
    const site = this.map.hills[this.hillIdx % this.map.hills.length];
    if (!this.roundSpawns) {
      const sp = this.map.spawns.map((c) => ({ c, d: Math.hypot(c.x - site.x, c.z - site.z) })).sort((a, b) => a.d - b.d);
      const n = sp.length;
      this.roundSpawns = {
        def: sp.filter((q) => q.d > site.r + 3).slice(0, Math.max(8, Math.floor(n * 0.15))).map((q) => q.c),
        att: sp.slice(Math.floor(n * 0.8)).map((q) => q.c),
      };
    }
    const list = p.team === this.attack ? this.roundSpawns.att : this.roundSpawns.def;
    let best = null, bestS = -1;
    for (let k = 0; k < 40; k++) {
      const c = list[(Math.random() * list.length) | 0];
      if (!c) break;
      let near = 99;
      for (const t of this.taken) near = Math.min(near, Math.hypot(t.x - c.x, t.z - c.z));
      if (near > bestS) { bestS = near; best = c; }
      if (near > 4) break;
    }
    if (best) this.taken.push(best);
    return best || this.map.spawns[0];
  }
  updateRounds(dt) {
    if (this.over) return;
    if (!this.round) { if (this.players.length) this.startRound(); return; }
    if (this.roundEndT > 0) { this.roundEndT -= dt; if (this.roundEndT <= 0) this.startRound(); return; }
    if (this.countdown > 0) return;
    const site = this.currentHill();
    const alive = (t) => this.players.filter((p) => p.alive && p.team === t);
    const att = alive(this.attack), def = alive(1 - this.attack);
    const inSite = (list) => list.filter((p) => Math.hypot(p.x - site.x, p.z - site.z) < site.r && p.y > site.y - 1 && p.y < site.y + 4);
    const aIn = inSite(att), dIn = inSite(def);
    // clutch: the last one standing on a team (that had teammates) against two or more
    if (!this.clutch) {
      for (const [mine, them] of [[att, def], [def, att]]) {
        if (mine.length === 1 && them.length >= 2 && this.players.some((q) => q !== mine[0] && q.team === mine[0].team)) {
          this.clutch = { id: mine[0].id, team: mine[0].team, n: them.length };
          this.emit({ e: 'clutch', id: mine[0].id, team: mine[0].team, n: them.length });
          break;
        }
      }
    }
    let win = null, why = '';
    if (!this.planted) {
      this.roundT -= dt;
      if (aIn.length && !dIn.length) this.plantP = Math.min(1, this.plantP + dt / ROUND.plant);
      else this.plantP = Math.max(0, this.plantP - dt / (ROUND.plant * 2));
      if (this.plantP >= 1) { this.planted = true; this.bombT = ROUND.fuse; this.defuseP = 0; this.emit({ e: 'planted', id: aIn[0].id }); }
      else if (!att.length) { win = 1 - this.attack; why = 'attackers wiped out'; }
      else if (!def.length) { win = this.attack; why = 'defenders wiped out'; }
      else if (this.roundT <= 0) { win = 1 - this.attack; why = 'time ran out'; }
    } else {
      this.bombT -= dt;
      if (dIn.length && !aIn.length) this.defuseP = Math.min(1, this.defuseP + dt / ROUND.defuse);
      else if (!dIn.length) this.defuseP = Math.max(0, this.defuseP - dt / ROUND.defuse);
      if (this.defuseP >= 1) { win = 1 - this.attack; why = 'charge defused'; }
      else if (this.bombT <= 0) { win = this.attack; why = 'charge went off'; this.emit({ e: 'boom', x: site.x, y: site.y, z: site.z }); }
      else if (!def.length) { win = this.attack; why = 'defenders wiped out'; }
    }
    if (win === null) return;
    this.teamScore[win]++;
    if (this.clutch && this.clutch.team === win) this.emit({ e: 'clutchWin', id: this.clutch.id, team: win, n: this.clutch.n });
    this.emit({ e: 'roundEnd', team: win, why, n: this.round });
    if (this.teamScore[win] >= this.goal) { this.over = true; this.emit({ e: 'end', team: win }); return; }
    this.roundEndT = ROUND.after;
  }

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
    if (this.mode.coop) { this.updateSiege(dt); return; }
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
      // a tie on the clock is never handed to anyone: overtime, next point wins
      if (this.mode.teams) { if (this.teamScore[0] !== this.teamScore[1]) winner = { team: this.teamScore[0] > this.teamScore[1] ? 0 : 1 }; }
      else { const [a, b] = [...this.players].sort((x, y) => y.score - x.score); if (a && (!b || a.score > b.score)) winner = { id: a.id }; }
      if (!winner && !this.overtime) { this.overtime = true; this.emit({ e: 'overtime' }); }
    }
    if (winner) {
      this.over = true;
      this.emit({ e: 'end', ...winner });
    }
  }

  // Bot Siege: humans together against waves of bots. Waves grow, bots get smarter and tougher.
  siegeWave(n) {
    const humans = this.players.filter((p) => p.kind !== 'bot').length || 1;
    const count = Math.min(10 - humans, Math.ceil(n * 0.7) + humans);
    const level = n <= 2 ? 'rookie' : n <= 4 ? 'chill' : n <= 6 ? 'normal' : n <= 8 ? 'sharp' : 'elite';
    const hp = 100 + Math.max(0, n - 5) * 15;
    const LO = n < 3 ? ['smg', 'rifle', 'scatter'] : ['rifle', 'smg', 'scatter', 'cannon', 'rail', 'rifle'];
    return { count, level, hp, LO };
  }
  updateSiege(dt) {
    if (!this.authority) return;
    const humans = this.players.filter((p) => p.kind !== 'bot');
    const bots = this.players.filter((p) => p.kind === 'bot');
    if (this.waveT > 0) {
      this.waveT -= dt;
      if (this.waveT <= 0) {
        // clear out last wave's bodies and send the next wave
        for (const b of bots) this.removePlayer(b.id);
        this.wave++;
        const W = this.siegeWave(this.wave);
        for (let i = 0; i < W.count; i++) {
          const used = new Set(this.players.map((p) => p.name));
          const name = BOT_NAMES.find((x) => !used.has(x)) || 'Bot' + i;
          const p = this.addPlayer({ name, kind: 'bot', loadout: W.LO[i % W.LO.length], team: 1 });
          p.brain = newBrain(W.level, p.style); p.skill = W.level; p.team = 1;
          this.respawn(p); p.hp = W.hp; p.spawnShield = 1.5;
        }
        this.assignColors();
        this.waveLeft = W.count;
        this.emit({ e: 'wave', n: this.wave, count: W.count, level: W.level });
      }
      return;
    }
    this.waveLeft = bots.filter((p) => p.alive).length;
    if (this.wave > 0 && this.waveLeft === 0) {
      this.teamScore[0] = this.wave;
      if (this.wave >= this.goal) { this.over = true; this.emit({ e: 'end', team: 0 }); return; }
      // wave cleared: everyone back up, full health, a breather
      for (const h of humans) { if (!h.alive) this.respawn(h); else { h.hp = 100; h.nades = NADE.count; } }
      this.lives = Math.max(0, this.lives) + 1;
      this.waveT = 6;
      this.emit({ e: 'msg', text: `Wave ${this.wave} cleared! +1 life · next wave in 6 seconds` });
      return;
    }
    // everyone down at once = the siege is lost
    if (humans.length && this.lives < 0 && humans.every((h) => !h.alive)) {
      this.lostT += dt;
      if (this.lostT > 1.2) { this.over = true; this.teamScore[0] = this.wave - 1; this.emit({ e: 'end', team: 1 }); }
    } else this.lostT = 0;
  }

  // --------------------------------------------------------------- network
  snapshot() {
    const r = (v) => Math.round(v * 100) / 100;
    return {
      t: 'snap',
      time: r(this.time), cd: r(this.countdown), over: this.over,
      hill: this.hillIdx, hillT: r(this.hillT), owner: this.hillOwner, ts: this.teamScore, wv: this.wave, wl: this.waveLeft, wt: r(this.waveT), lv: this.lives,
      sd: this.mode.br ? [this.sdRound || 0, r(this.sdEndT || 0), r(this.sdT || 0), ...(this.storm ? [r(this.storm.x), r(this.storm.z), r(this.storm.r0), r(this.storm.r1)] : [])] : undefined,
      rd: this.mode.rounds ? [this.round || 0, this.attack || 0, r(this.roundT || 0), r(this.plantP || 0), this.planted ? 1 : 0, r(this.bombT || 0), r(this.defuseP || 0), r(this.roundEndT || 0)] : undefined,
      pk: this.pickups.map((p) => (p.up ? 1 : 0)),
      p: this.players.map((p) => ({
        id: p.id, n: p.name, k: p.kind === 'bot' ? 'b' : 'h', bs: p.style, bl: p.kind === 'bot' ? p.skill : undefined, c: p.color, tm: p.team,
        x: r(p.x), y: r(p.y), z: r(p.z), vx: r(p.vx || 0), vz: r(p.vz || 0), yw: r(p.yaw), pt: r(p.pitch),
        a: p.alive ? 1 : 0, cr: p.crouch ? 1 : 0, ad: p.ads || p.scoping ? 1 : 0, ln: r(p.lean || 0), ss: p.spawnShield > 0 ? 1 : 0, rl: p.reloadT > 0 ? r(1 - p.reloadT / WEAPONS[p.weapon].reload) : 0, hp: Math.ceil(p.hp), w: p.weapon, am: p.ammo,
        s: p.score, ki: p.kills, de: p.deaths, dm: Math.round(p.dmg || 0), as: p.assists || 0, mk: p.markT > 0 ? p.markTeam + 2 : 0, ti: p.tier, l: p.leader ? 1 : 0, od: p.overdriveT > 0 ? 1 : 0,
        rs: r(p.respawnT), rg: p.rung, rk: p.rungKills,
        sh: Math.ceil(p.shield), sk: p.streak, nd: p.nades, rd: p.radarT > 0 ? 1 : 0, pg: p.pingT > 0 ? 1 : 0, li: p.life, lv: p.level, dc: r(p.dashCd),
      })),
    };
  }
}

const r2 = (v) => Math.round(v * 100) / 100;

// Bots tell their team what they know, the way people on voice chat do: where the enemy who hit or
// dropped a teammate is. Only bots with enough fight sense listen (Rookies never do).
function teamCall(game, vic, att, range, minIq, down = false) {
  for (const m of game.players) {
    if (m === vic || !m.alive || !m.brain || m.team !== vic.team || m.brain.iq < minIq) continue;
    if (Math.hypot(m.x - vic.x, m.z - vic.z) > range) continue;
    const old = m.brain.seen.get(att.id);
    if (!old || game.time - old.t > 0.5) m.brain.seen.set(att.id, { x: att.x, y: att.y, z: att.z, t: game.time, heard: true, call: true });
    // a teammate was knocked out from there: for a while, smart bots keep out of that spot's sight lines and come round it
    if (down && m.brain.iq >= 0.55) m.brain.danger = { x: att.x, y: att.y, z: att.z, until: game.time + DANGER_T };
  }
}

// MVP: the best player in the whole match, on either team. Damage counts next to knockouts, so a player
// who did the work but lost the last hits is not buried, and being on the winning side is a bonus, not a must.
//   rating = damage dealt + 50 per knockout + 25 per assist - 20 per time knocked out + 2 per objective point, +15% for winning
export const MVP = { kill: 50, assist: 25, death: 20, obj: 2, win: 1.15 };
export function mvpScore(p, won, mode) {
  const obj = mode === 'hill' ? (p.score || 0) * MVP.obj : 0;
  const base = (p.dmg || 0) + MVP.kill * (p.kills || 0) + MVP.assist * (p.assists || 0) - MVP.death * (p.deaths || 0) + obj;
  return Math.round(Math.max(0, base) * (won ? MVP.win : 1));
}
// end = the 'end' event ({ team } in team modes, { id } otherwise)
export function pickMvp(game, end = {}) {
  let best = null;
  for (const p of game.players) {
    const won = game.mode.coop ? end.team === 0 : end.team !== undefined ? p.team === end.team : p.id === end.id;
    const v = mvpScore(p, won, game.s.mode);
    if (v > 0 && (!best || v > best.v)) best = { p, v, won };
  }
  return best;
}

// explosions shove you: stand on one to rocket-jump
export function knockback(b, n, k) {
  const dx = b.x - n.x, dz = b.z - n.z, dy = b.y + 0.9 - n.y;
  const l = Math.hypot(dx, dy, dz) || 1;
  const f = NADE.push * Math.max(0.25, k);
  b.vx += (dx / l) * f; b.vz += (dz / l) * f;
  b.vy = Math.max(b.vy, 0) + Math.max(0.35, (dy / l)) * f * 0.85;
  b.grounded = false;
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
