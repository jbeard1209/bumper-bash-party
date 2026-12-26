// Match rules, damage, scoring, catch-up boosts, pickups and respawns.
// The host's copy of the game is the "real" one; guests mirror it.
import { CELL, rayMap, canSee, groundAt } from './maps.js';
import { newBody, stepBody, eyeHeight, R, leanOffset, stepNade, NADE_R, nadeDue } from './physics.js';
import { WEAPONS, LADDER, falloff, SWAP_TIME, NADE, DASH, STREAKS, SIDEARMS, sideFor, LOADOUTS } from './weapons.js';
import { thinkBot, newBrain, STYLE_IDS } from './bots.js';
import { pickSpawn, pickStart, noteSpawn, noteDeath, SPAWN } from './spawns.js';

// Siege-like pace: sprint is only a little faster than walking (4.8 -> 6.0 m/s)
export const SPRINT_MUL = 1.25;
// Defuse round timings (seconds)
export const ROUND = { time: 120, prep: 4, plant: 3, defuse: 8, fuse: 30, after: 4 };
// after anyone spawns, enemies may not spawn near them (or near where they appeared) for this long
export const SPAWN_GUARD_T = SPAWN.guardT, SPAWN_GUARD_R = SPAWN.guardR, SPAWN_BACK_R = SPAWN.backR;

// Frenzy is won on points, not kills (the owner, Dec 22: someone on 21 kills and 20 deaths was beating someone
// on 10 kills and none, "which is dumb"). You earn a point per point of damage, 50 for a knockout, 25 for an
// assist, 25 for revenge and 25 per bounty star; you lose 125 every time you are knocked out (never below 0).
// (125, not 100: with the revenge bonus a knockout can pay 175, and 21 knockouts with 20 deaths must still lose to 10 and 0.)
// So trading one for one barely moves you (about +50 a life), and staying alive is worth as much as a kill.
// 10 knockouts and no deaths is about 1500; 21 knockouts and 20 deaths is about 1150.
export const POINTS = { dmg: 1, kill: 50, assist: 25, revenge: 25, star: 25, death: -125 };
export const ARMOUR = 40;      // armour is always a flat +40 on top of your 100 health, and it takes hits first
export const CAMP = { r: 7, kills: 2, show: 6, within: 20 }; // 2 knockouts from the same spot inside 20 s: you show on every map for 6 s
export const HILL = { move: 40, warn: 10, rate: 4 }; // the zone moves every 40 s and says where 10 s ahead
export const DUO = { respawn: 8, grow: 4, max: 20 }; // Duo Showdown: back after 8 s, +4 s each time, while your partner lives

// rules: the two or three lines the start card shows for this mode (few words: they have to be read in seconds)
export const MODES = {
  frenzy: { name: 'Frenzy', blurb: 'Everyone for themselves. Points for damage, knockouts and assists; lose points when you go down.', goal: 2500,
    rules: ['Damage and knockouts score points', 'Going down costs you 125', 'First to the target wins'] },
  ladder: { name: 'Weapon Ladder', blurb: 'Every 2 kills swaps your gun. First through all 5 wins.', goal: LADDER.length * 2,
    rules: ['2 knockouts: next gun', 'First through all 5 guns wins'] },
  hill: { name: 'Hill Hold', blurb: 'Stand in the glowing zone alone to score. It moves every 40s.', goal: 75,
    rules: ['Stand in the glowing zone, alone', 'An enemy inside stops the score', 'It moves: watch for the next spot'] },
  squad: { name: 'Squad Clash', blurb: 'Two teams. Humans team up by default.', goal: 30, teams: true,
    rules: ['Two teams, knockouts score', 'A ★ enemy is worth one extra'] },
  defuse: { name: 'Defuse', blurb: 'Siege-style rounds, one life each. Plant the charge or stop it. First to 4.', goal: 4, teams: true, rounds: true,
    rules: ['One life a round', 'Attack: stand in the site to plant', 'Defend: stop them or defuse it'] },
  showdown: { name: 'Showdown', blurb: 'Last one standing. One life each round and the storm closes in. First to 3 round wins.', goal: 3, br: true,
    rules: ['One life. Last one standing wins', 'You heal back half of each hit', 'A knockout heals you fully'] },
  duos: { name: 'Duo Showdown', blurb: 'Teams of two, last team standing. Go down and you are back in a few seconds, as long as your partner is still up.', goal: 3, br: true, duo: true,
    rules: ['Teams of two. Last team standing', 'Down? Back soon if your partner lives', 'Both down: your team is out'] },
  siege: { name: 'Bot Siege', blurb: 'Co-op: survive 10 waves of bots together. They get bigger and smarter.', goal: 10, teams: true, coop: true,
    rules: ['Together against 10 waves of bots', 'You share 5 lives'] },
};

// Kill cam (see your knockout through the other player's eyes): only where you have one life per round,
// so it never keeps you out of a match you could be back in (the person's rule, Dec 20).
// in the zone: within its circle, on or near its floor (a zone on steps counts every step of it)
export const inHill = (h, p) => Math.hypot(p.x - h.x, p.z - h.z) < h.r && p.y > h.y - 3.2 && p.y < h.y + 5;
export const hasKillCam = (mode) => { const m = MODES[mode]; return !!m && !!(m.br || m.rounds) && !m.coop && !m.duo; }; // (Duo Showdown: you may be back in seconds)

// Bounty: a streak makes you worth more. Two kills in a row and you carry a gold star badge everyone can
// see; it grows every two kills. Whoever takes you down claims it, and the reward is one clear thing per mode:
// Frenzy +25 points a star, Squad Clash one extra point for the team, Showdown +40 armour.
// (Dec 26: taken out of Weapon Ladder and Hill Hold. The owner could not tell what it did there, and what it
// did, skipping a gun or a few zone points, cut across what those modes are about.)
export const BOUNTY_MODES = { frenzy: 1, squad: 1, showdown: 1, duos: 1 };
// what claiming a bounty of n stars gives in this mode, as the words shown on screen
export const bountyReward = (mode, n) => (mode === 'frenzy' ? `+${POINTS.star * (n - 1)} POINTS` : mode === 'squad' ? '+1 FOR THE TEAM' : `+${ARMOUR} ARMOUR`);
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
    const a = mid + (i / 24) * Math.PI * 2, o = open(a), sc = o + 8 * Math.cos(a - mid) - (o < 5 ? 30 : 0); // never nose-to-wall if any way is open
    if (sc > bestS) { bestS = sc; best = a; }
  }
  return best;
}

// A thrown grenade leaves the hand like this (the landing preview uses the same two functions).
export function throwVel(yaw, pitch, bvx = 0, bvz = 0) {
  const cy = Math.cos(pitch);
  return [-Math.sin(yaw) * cy * NADE.speed + bvx * 0.4, Math.sin(pitch) * NADE.speed + NADE.lift, -Math.cos(yaw) * cy * NADE.speed + bvz * 0.4];
}
// With a map given, the same rule as spawnNade: a hand that would be inside a wall throws from the body.
export function throwPos(p, map) {
  const pos = [p.x - Math.sin(p.yaw) * 0.4, p.y + eyeHeight(p.body) - 0.1, p.z - Math.cos(p.yaw) * 0.4];
  if (map && groundAt(map, pos[0], pos[2], NADE_R) > pos[1] - NADE_R) { pos[0] = p.x; pos[2] = p.z; }
  return pos;
}
// Where a grenade thrown from pos with vel goes: the points of its flight and where it bursts.
// Steps the very same stepNade as a live grenade, so the preview cannot disagree with the throw.
export function nadePath(map, pos, vel, dt = 1 / 30) {
  const n = { x: pos[0], y: pos[1], z: pos[2], vx: vel[0], vy: vel[1], vz: vel[2], t: 0 };
  const pts = [[n.x, n.y, n.z]];
  let due = null;
  while (!(due = nadeDue(map, n, NADE.fuse, NADE.maxFuse)) || due === 'wait') { stepNade(map, n, dt, NADE.grav); pts.push([n.x, n.y, n.z]); }
  return { pts, end: [n.x, n.y, n.z], hit: n.hitT !== undefined, t: n.t, dud: due === 'dud' };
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
    this.hillIdx = 0; this.hillT = HILL.move; this.hillOwner = null; this.hillNext = null;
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

  addPlayer({ id, name, kind, loadout, team, style, sidearm }) {
    const p = {
      id: id ?? this.nextId++, name, kind, alive: false, hp: 100,
      body: newBody(0, 0, 0), x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, crouch: false,
      loadout: loadout || 'rifle', weapon: loadout || 'rifle', ammo: 0, reloadT: 0, fireCd: 0, triggerWas: false,
      score: 0, kills: 0, deaths: 0, streak: 0, rung: 0, rungKills: 0, hillPts: 0, pts: 0, owed: 0, nemesis: null, campN: 0, outs: 0,
      respawnT: 0.5, dmg: 0, assists: 0, markT: 0, markTeam: -1, pingCd: 0, overdriveT: 0, lastHurtT: -99, tier: 0, leader: false,
      color: '#fff', team: team ?? -1, lastAttacker: null, spawnShield: 0,
      sidearm: sidearm || 'pistol', slots: [loadout || 'rifle', sideFor(loadout || 'rifle', sidearm)], slot: 0, mags: {}, nades: NADE.count, dashCd: 0, shield: 0,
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
    if ((this.mode.teams || this.mode.duo) && total % 2 && total < 10) total++;
    if (this.mode.duo) total = Math.max(4, total); // at least two teams
    const humans = this.players.filter((p) => p.kind !== 'bot').length;
    let want = Math.max(0, Math.min(10, total) - humans);
    const bots = this.players.filter((p) => p.kind === 'bot');
    while (bots.length > want) { const b = bots.pop(); this.removePlayer(b.id); }
    let k = bots.length;
    // Guns are dealt at random every match (Dec 26: the same bot always had the same gun, which did not feel
    // like playing people). Dealt from a shuffled bag so a match still shows every gun before any repeats,
    // and in team modes in pairs (bots join the teams in turn), so both teams get the same set.
    const deal = (bag, all) => { if (!bag.length) { bag.push(...all); for (let i = bag.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [bag[i], bag[j]] = [bag[j], bag[i]]; } } return bag.pop(); };
    this.gunBag = this.gunBag || []; this.sideBag = this.sideBag || [];
    const paired = this.mode.teams;
    while (k < want) {
      const used = new Set(this.players.map((p) => p.name));
      const free = BOT_NAMES.filter((n) => !used.has(n));
      const name = free.length ? free[(Math.random() * free.length) | 0] : 'Bot' + k;
      if (!paired || !this.pairGuns) this.pairGuns = { loadout: deal(this.gunBag, LOADOUTS), sidearm: deal(this.sideBag, SIDEARMS), n: 0 };
      this.addPlayer({ name, kind: 'bot', loadout: this.pairGuns.loadout, sidearm: this.pairGuns.sidearm });
      if (paired && ++this.pairGuns.n >= 2) this.pairGuns = null;
      k++;
    }
    this.balanceTeams();
  }

  balanceTeams() {
    if (this.mode.duo) { // pairs: people are put together first (two friends are a team), bots fill the rest
      const order = [...this.players.filter((p) => p.kind !== 'bot'), ...this.players.filter((p) => p.kind === 'bot')];
      order.forEach((p, i) => { p.team = i >> 1; });
      this.assignColors(); return;
    }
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
    for (const p of this.players) p.color = this.mode.duo && p.team >= 0 ? PLAYER_COLORS[p.team % PLAYER_COLORS.length] : this.mode.teams && p.team >= 0 ? TEAM_COLORS[p.team] : PLAYER_COLORS[k++ % PLAYER_COLORS.length];
  }

  // teams: two sides. duo: pairs (team = pair number). otherwise everyone for themselves.
  enemies(a, b) { return a !== b && (!(this.mode.teams || this.mode.duo) || a.team !== b.team); }
  mates(a, b) { return a !== b && !!(this.mode.teams || this.mode.duo) && a.team === b.team && a.team >= 0; }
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
    if (this.mode.br && this.sdRound) return this.sdSpawn(p);
    // Fair spawns: see spawns.js (never near or in sight of an enemy, never beside a fresh spawn, and the
    // steps out of the spot are hidden too)
    return pickSpawn(this, p, this.teamSide(p));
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
    p.alive = true; p.hp = 100; p.owed = 0; p.spawnShield = SPAWN_SHIELD;
    p.spawnT = this.time; p.spawnX = c.x; p.spawnZ = c.z;
    noteSpawn(this, p, c);
    p.weapon = this.s.mode === 'ladder' ? LADDER[Math.min(p.rung, LADDER.length - 1)] : p.loadout;
    p.slots = this.s.mode === 'ladder' ? [p.weapon] : [p.weapon, sideFor(p.weapon, p.sidearm)];
    p.slot = 0; p.mags = {};
    p.ammo = WEAPONS[p.weapon].mag; p.reloadT = 0; p.fireCd = 0.2;
    p.nades = NADE.count; p.nadeT = 0; p.dashCd = 0; p.shield = 0; p.radarT = 0;
    p.life = (p.life || 0) + 1;
    if (p.tx !== undefined) { p.tx = p.x; p.ty = p.y; p.tz = p.z; }
    if (p.brain) p.brain.reset = true;
    this.emit({ e: 'spawn', id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, w: p.weapon, w2: p.slots[1] || null, life: p.life });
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
      if (this.countdown <= 0) p.spawnShield = Math.max(0, p.spawnShield - dt); // the count-in doesn't use it up: it runs from GO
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
        } else if (this.authority && this.mode.duo && !this.over && p.duoBack && !(this.sdEndT > 0) && this.countdown <= 0) {
          // Duo Showdown: you come back beside your partner for as long as they are still standing
          const mate = this.players.find((o) => this.mates(p, o) && o.alive);
          if (!mate) { p.duoBack = false; p.respawnT = 1e9; }
          else { p.respawnT -= dt; if (p.respawnT <= 0) { p.duoBack = false; this.respawn(p); } }
        }
        continue;
      }
      if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) p.ammo = WEAPONS[p.weapon].mag; }
      // grenades come back one at a time (on a guest the host's count wins; this keeps the button's ring moving)
      if (p.nades < NADE.count) { p.nadeT = (p.nadeT || 0) + dt; if (p.nadeT >= NADE.recharge) { p.nadeT = 0; if (this.authority) p.nades++; } } else p.nadeT = 0;
      if (this.authority && this.time - p.lastHurtT > REGEN_DELAY && p.hp < 100) {
        if (this.mode.br) { // Showdown: only half of each hit comes back by itself (p.owed); the rest takes a knockout or a med kit
          const h = Math.min(REGEN_RATE * dt, p.owed, 100 - p.hp);
          if (h > 0) { p.hp += h; p.owed -= h; }
        } else p.hp = Math.min(100, p.hp + REGEN_RATE * dt);
      }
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
    if (p.nades === NADE.count - 1) p.nadeT = 0; // the refill clock starts when the first one leaves your hand
    if (!vel) {
      vel = throwVel(p.yaw, p.pitch, p.body.vx, p.body.vz);
    }
    const pos = from || throwPos(p);
    if (!this.authority) return { pos, vel }; // the host spawns the real one
    return this.spawnNade(p, pos, vel);
  }

  spawnNade(p, pos, vel, id) {
    // thrown while pressed against a wall: the hand would be inside it, so it leaves from the body instead
    if (groundAt(this.map, pos[0], pos[2], NADE_R) > pos[1] - NADE_R) pos = [p.x, pos[1], p.z];
    const n = { id: id ?? this.nadeId++, owner: p.id, x: pos[0], y: pos[1], z: pos[2], vx: vel[0], vy: vel[1], vz: vel[2], t: 0 };
    this.nadeList.push(n);
    if (this.authority) this.emit({ e: 'nade', id: n.id, owner: p.id, pos: pos.map(r2), vel: vel.map(r2) });
    return n;
  }

  updateNades(dt) {
    const map = this.map;
    for (const n of this.nadeList) {
      stepNade(map, n, dt, NADE.grav); // physics.js: shared with the landing preview
      // the fuse starts when it first touches something, so it bursts where it was thrown to
      // ...and never on a roof or outside the arena (physics.js nadeDue): it waits until it is back in play
      const due = nadeDue(map, n, NADE.fuse, NADE.maxFuse);
      if (due === 'boom' && this.authority && !n.done) { n.done = true; this.explode(n); }
      if (due === 'dud' || n.t >= NADE.maxFuse + 4) n.done = true;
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
        if (o === p || !o.alive || !this.enemies(p, o)) continue; // shots pass through teammates and duo partners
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
    if (att !== vic && !this.enemies(att, vic)) return; // never your own team or your duo partner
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
      if (this.s.mode === 'frenzy') this.addPts(att, dealt * POINTS.dmg);
      // who hurt this player during this life, for assists
      const hb = vic.hurtBy || (vic.hurtBy = {}); const h = hb[att.id] || (hb[att.id] = { d: 0, t: 0 }); h.d += dealt; h.t = this.time;
    }
    let rest = dmg;
    if (vic.shield > 0) { const a = Math.min(vic.shield, rest); vic.shield -= a; rest -= a; }
    vic.hp -= rest; vic.lastHurtT = this.time; vic.lastAttacker = att.id;
    if (this.mode.br && rest > 0) vic.owed = Math.min(100 - Math.max(0, vic.hp), (vic.owed || 0) + rest / 2); // half of what got through heals back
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
    noteDeath(this, vic);
    vic.respawnT = Math.max(1.4, RESPAWN - 0.6 * vic.tier);
    vic.owed = 0; vic.campN = 0;
    if (this.s.mode === 'frenzy') this.addPts(vic, POINTS.death);
    if (this.mode.duo) { // back after a wait that grows each time, while the partner is alive
      const mate = this.players.find((o) => this.mates(vic, o) && o.alive);
      vic.duoBack = !!mate; vic.outs = (vic.outs || 0) + 1;
      const D = { ...DUO, ...(this.s.duo || {}) }; // (settings.duo lets the rule test try other timings)
      if (this.sdT > STORM.end) vic.duoBack = false; // the storm has closed: no more comebacks, the round has to end
      vic.respawnT = vic.duoBack ? Math.min(D.max, D.respawn + D.grow * (vic.outs - 1)) : 1e9;
      if (!mate) for (const o of this.players) if (this.mates(vic, o)) { o.duoBack = false; o.respawnT = 1e9; } // both down: the team is out
    }
    if (this.mode.coop && vic.kind !== 'bot') { this.lives--; vic.respawnT = this.lives >= 0 ? 4 : 1e9; } // shared team lives
    if (this.mode.teams && att && att !== vic) teamCall(this, vic, att, 45, 0.3, true); // the team knows where a teammate went down from
    // ...and the bot who just went down remembers the angle that got them, like anyone would
    if (att && att !== vic && vic.brain && vic.brain.iq >= 0.3) vic.brain.danger = { id: att.id, x: att.x, y: att.y, z: att.z, until: this.time + (vic.brain.smart ? 40 : DANGER_T) }; // smart bots come back for whoever is holding that spot
    // assists: anyone else who did real damage to them shortly before the knockout (teammates of the
    // finisher in team modes, anyone in free-for-all)
    if (att && att !== vic && vic.hurtBy) for (const id in vic.hurtBy) {
      const h = vic.hurtBy[id], o = this.byId(+id);
      if (!o || o === att || o === vic || h.d < ASSIST.dmg || this.time - h.t > ASSIST.window) continue;
      if ((this.mode.teams || this.mode.duo) && o.team !== att.team) continue;
      o.assists = (o.assists || 0) + 1;
      if (this.s.mode === 'frenzy') this.addPts(o, POINTS.assist);
      this.emit({ e: 'assist', id: o.id, vic: vic.id });
    }
    vic.hurtBy = null; vic.markT = 0;
    let bounty = 0, revenge = false;
    if (att && att !== vic) {
      const before = this.bountyOn ? bountyOf(att) : 1;
      att.kills++; att.streak++;
      if (this.bountyOn && bountyOf(att) > before) this.emit({ e: 'bountyUp', id: att.id, n: bountyOf(att) });
      const reward = STREAKS[att.streak];
      if (reward) {
        if (reward === 'radar') att.radarT = 12;
        if (reward === 'shield') att.shield = ARMOUR;
        if (reward === 'hyper') att.overdriveT = 12;
        this.emit({ e: 'streak', id: att.id, kind: reward, n: att.streak });
      }
      bounty = worth > 1 ? worth : 0;
      // revenge: you took down whoever last took you down
      revenge = att.nemesis === vic.id;
      if (revenge) att.nemesis = null;
      vic.nemesis = att.id;
      if (this.s.mode === 'frenzy') this.addPts(att, POINTS.kill + (bounty ? POINTS.star * (bounty - 1) : 0) + (revenge ? POINTS.revenge : 0));
      if (this.s.mode === 'squad') { const n = bounty ? 2 : 1; att.score += n; if (att.team >= 0) this.teamScore[att.team] += n; }
      if (this.mode.br) { // Showdown: every knockout heals you to full; a bounty adds armour on top
        att.hp = 100; att.owed = 0;
        if (bounty) att.shield = ARMOUR;
      }
      // camping an angle is fine, but two knockouts from the same spot and everyone's map shows where you are
      // (not in Hill Hold: standing in the zone is the whole point there)
      if (Math.hypot(att.x - (att.campX ?? 1e9), att.z - (att.campZ ?? 1e9)) < CAMP.r && this.time - (att.campT ?? -1e9) < CAMP.within) att.campN = (att.campN || 0) + 1;
      else { att.campN = 1; att.campX = att.x; att.campZ = att.z; }
      att.campT = this.time;
      if (att.campN >= CAMP.kills && !this.mode.coop && this.s.mode !== 'hill') {
        att.pingT = Math.max(att.pingT, CAMP.show);
        for (const o of this.players) if (o.brain && o.alive && this.enemies(o, att)) o.brain.seen.set(att.id, { x: att.x, y: att.y, z: att.z, t: this.time, call: true });
        this.emit({ e: 'camp', id: att.id, n: att.campN });
      }
      if (this.s.mode === 'defuse') att.score++; // rounds, not kills, win Defuse
      if (this.s.mode === 'siege' && att.kind !== 'bot') att.score++;
      if (this.s.mode === 'ladder') {
        att.rungKills += 1;
        if (att.rungKills >= 2) {
          att.rungKills = 0; att.rung++;
          if (att.rung < LADDER.length) { att.weapon = LADDER[att.rung]; att.ammo = WEAPONS[att.weapon].mag; att.reloadT = 0; this.emit({ e: 'rung', id: att.id, w: att.weapon }); }
        }
        att.score = att.rung * 2 + att.rungKills;
      }
      if (this.s.mode === 'hill') att.score = Math.floor(att.hillPts);
    }
    this.emit({ e: 'kill', att: att ? att.id : null, vic: vic.id, head, w: att ? (nade ? 'nade' : att.weapon) : null, self: selfNade, bounty, rev: revenge ? 1 : 0, streak: att ? att.streak : 0, x: vic.x, y: vic.y, z: vic.z });
  }

  // Frenzy points: never below zero, and the score everyone sees is the whole number
  addPts(p, n) { p.pts = Math.max(0, (p.pts || 0) + n); p.score = Math.round(p.pts); }

  // catch-up: work out who's behind and by how much
  updateTiers() {
    const scoreOf = (p) => this.mode.teams ? this.teamScore[p.team] || 0 : p.score;
    if (this.mode.duo) { for (const p of this.players) { p.tier = 0; p.leader = false; } return; }
    const unit = this.s.mode === 'frenzy' ? 300 : this.s.mode === 'hill' ? 15 : this.s.mode === 'ladder' ? 2 : this.mode.br ? 1 : 3;
    let top = 0;
    for (const p of this.players) top = Math.max(top, scoreOf(p));
    const sorted = [...this.players].sort((a, b) => scoreOf(b) - scoreOf(a));
    for (const p of this.players) {
      const gap = top - scoreOf(p);
      p.tier = Math.min(2, Math.floor(gap / unit));
      p.leader = !this.mode.teams && !this.mode.duo && p === sorted[0] && scoreOf(p) > 0 && (sorted.length < 2 || scoreOf(p) - scoreOf(sorted[1]) >= Math.max(2, unit * 0.67));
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
    for (const p of this.players) { p.alive = false; p.hp = 100; p.streak = 0; p.outs = 0; p.duoBack = false; p.shield = 0; }
    this.sdStart = true; // everyone is being placed for the start of a round
    const order = [...this.players].sort(() => Math.random() - 0.5);
    if (this.mode.duo) order.sort((a, b) => a.team - b.team); // partners are placed one after the other, side by side
    for (const p of order) this.respawn(p);
    this.sdStart = false;
    this.countdown = this.sdRound === 1 ? Math.max(this.countdown, 3) : 3;
    this.emit({ e: 'sdRound', n: this.sdRound });
  }
  // round starts: far apart and out of sight of each other (spawns.js)
  sdSpawn(p) {
    if (this.mode.duo) {
      const mate = this.players.find((o) => this.mates(p, o) && o.alive);
      if (mate && (this.sdStart || (this.s.duo || {}).spawn !== 'safe')) return this.besideMate(p, mate);
      if (mate) { const inside = this.map.spawns.filter((c) => !this.inStorm(c, 4)); return pickSpawn(this, p, inside.length > 8 ? inside : null); } // (test variant: a safe spot away from the fight)
    }
    const c = pickStart(this, this.taken);
    this.taken.push(c);
    return c;
  }
  // Duo Showdown: next to your partner (2 to 12 m away), inside the safe circle, and out of every enemy's sight
  // if any such spot exists. At the start of a round that is simply the spot beside them.
  besideMate(p, mate) {
    const map = this.map, foes = this.players.filter((o) => o.alive && this.enemies(p, o));
    let best = null, bestS = -1e9;
    for (const c of map.spawns) {
      const d = Math.hypot(c.x - mate.x, c.z - mate.z);
      if (d < 2 || d > (this.sdStart ? 6 : 12)) continue;
      let sc = -d + Math.random();
      if (this.storm && Math.hypot(c.x - this.storm.x, c.z - this.storm.z) > this.storm.r - 3) sc -= 100;
      if (!this.sdStart) for (const f of foes) {
        const fd = Math.hypot(c.x - f.x, c.z - f.z);
        if (fd < 15) sc -= 40;
        if (fd < 90 && canSee(map, { x: f.x, y: f.y + 1.6, z: f.z }, { x: c.x, y: c.y + 1.6, z: c.z })) sc -= 60;
      }
      else for (const t of this.taken) if (Math.hypot(t.x - mate.x, t.z - mate.z) > 1 && canSee(map, { x: t.x, y: t.y + 1.6, z: t.z }, { x: c.x, y: c.y + 1.6, z: c.z })) sc -= 60;
      if (sc > bestS) { bestS = sc; best = c; }
    }
    // mid-round and every spot beside the partner is in an enemy's sight (they are mid-fight): come back at a
    // safe spot inside the circle instead, and run to them
    if (!this.sdStart && (!best || bestS < -30)) {
      const inside = map.spawns.filter((c) => !this.inStorm(c, 4));
      return pickSpawn(this, p, inside.length > 8 ? inside : null);
    }
    best = best || { x: mate.x, y: mate.y, z: mate.z };
    if (this.sdStart) this.taken.push(best);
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
    if (this.mode.duo) { // last team standing: a team is in for as long as one of the two is up
      const teams = new Set(alive.map((p) => p.team));
      if (teams.size > 1 || this.players.length < 3) return;
      const w = alive[0] || null, pair = w ? this.players.filter((p) => p.team === w.team) : [];
      for (const p of pair) p.score++;
      for (const p of this.players) p.duoBack = false;
      this.emit({ e: 'sdEnd', id: w ? w.id : null, pair: w ? w.team : -1, n: this.sdRound });
      if (w && w.score >= this.goal) { this.over = true; this.emit({ e: 'end', id: w.id, pair: w.team }); return; }
      this.sdEndT = 4;
      return;
    }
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
    // Hill Hold: with the move a few seconds off, anyone not already scoring sets off for the next spot (it is marked)
    if (this.s.mode === 'hill' && site && this.hillNext != null && this.hillT < 6 && this.hillOwner !== p.id) return this.map.hills[this.hillNext];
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
      const n = this.map.hills.length;
      // where it goes next is decided, and shown, a few seconds before it moves: you can set off early
      if (this.hillT <= HILL.warn && this.hillNext == null && n > 1) {
        this.hillNext = (this.hillIdx + 1 + Math.floor(Math.random() * (n - 1))) % n;
        this.emit({ e: 'hillSoon', i: this.hillNext, t: HILL.warn });
      }
      if (this.hillT <= 0) {
        this.hillT = HILL.move;
        this.hillIdx = this.hillNext ?? this.hillIdx;
        this.hillNext = null;
        this.emit({ e: 'msg', text: 'The zone moved!' });
      }
      const h = this.currentHill();
      const inside = this.players.filter((p) => p.alive && inHill(h, p));
      this.hillOwner = inside.length === 1 ? inside[0].id : inside.length > 1 ? -1 : null;
      if (inside.length === 1) {
        const p = inside[0];
        p.hillPts += dt * HILL.rate * (1 + 0.25 * p.tier);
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
      hill: this.hillIdx, hillT: r(this.hillT), hn: this.hillNext ?? -1, owner: this.hillOwner, ts: this.teamScore, wv: this.wave, wl: this.waveLeft, wt: r(this.waveT), lv: this.lives,
      sd: this.mode.br ? [this.sdRound || 0, r(this.sdEndT || 0), r(this.sdT || 0), ...(this.storm ? [r(this.storm.x), r(this.storm.z), r(this.storm.r0), r(this.storm.r1)] : [])] : undefined,
      rd: this.mode.rounds ? [this.round || 0, this.attack || 0, r(this.roundT || 0), r(this.plantP || 0), this.planted ? 1 : 0, r(this.bombT || 0), r(this.defuseP || 0), r(this.roundEndT || 0)] : undefined,
      pk: this.pickups.map((p) => (p.up ? 1 : 0)),
      p: this.players.map((p) => ({
        id: p.id, n: p.name, k: p.kind === 'bot' ? 'b' : 'h', bs: p.style, bl: p.kind === 'bot' ? p.skill : undefined, c: p.color, tm: p.team,
        x: r(p.x), y: r(p.y), z: r(p.z), vx: r(p.vx || 0), vz: r(p.vz || 0), yw: r(p.yaw), pt: r(p.pitch),
        a: p.alive ? 1 : 0, cr: p.crouch ? 1 : 0, ad: p.ads || p.scoping ? 1 : 0, ln: r(p.lean || 0), ss: p.spawnShield > 0 ? 1 : 0, rl: p.reloadT > 0 ? r(1 - p.reloadT / WEAPONS[p.weapon].reload) : 0, hp: Math.ceil(p.hp), w: p.weapon, am: p.ammo,
        s: p.score, ki: p.kills, de: p.deaths, dm: Math.round(p.dmg || 0), as: p.assists || 0, mk: p.markT > 0 ? p.markTeam + 2 : 0, ti: p.tier, l: p.leader ? 1 : 0, od: p.overdriveT > 0 ? 1 : 0,
        rs: r(Math.min(999, p.respawnT)), rg: p.rung, rk: p.rungKills, db: p.duoBack ? 1 : 0,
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
    if (down && m.brain.iq >= 0.55) m.brain.danger = { id: att.id, x: att.x, y: att.y, z: att.z, until: game.time + (m.brain.smart ? 40 : DANGER_T) };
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
