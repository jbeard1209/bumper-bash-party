// Bot brains. Bots only see what a player would see (bushes hide enemies), lead their shots,
// dodge incoming fire, retreat to heal, play the objective, and use supers when they're worth it.
import { HEROES, RULES } from './data.js';
import { MOVE_BLOCK } from './sim.js';

const hypot = Math.hypot;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const BOT_LEVELS = {
  chill: { react: 0.55, aimErr: 0.22, dodge: 0.2, think: 0.32, lead: 0.4, smart: 0.3 },
  normal: { react: 0.3, aimErr: 0.1, dodge: 0.55, think: 0.2, lead: 0.8, smart: 0.7 },
  sharp: { react: 0.16, aimErr: 0.04, dodge: 0.85, think: 0.11, lead: 1.0, smart: 1.0 },
};

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

// ---------- A* on the tile grid ----------
function astar(grid, sx, sy, gx, gy, maxIter = 2500) {
  const W = grid.w, H = grid.h;
  const si = clamp(Math.floor(sx), 0, W - 1), sj = clamp(Math.floor(sy), 0, H - 1);
  let gi = clamp(Math.floor(gx), 0, W - 1), gj = clamp(Math.floor(gy), 0, H - 1);
  if (grid.moveBlocked(gi, gj)) { const f = grid.nearestFree(gx, gy); gi = Math.floor(f.x); gj = Math.floor(f.y); }
  const start = sj * W + si, goal = gj * W + gi;
  if (start === goal) return [{ x: gx, y: gy }];
  const g = new Float32Array(W * H).fill(1e9), came = new Int32Array(W * H).fill(-1), closed = new Uint8Array(W * H);
  const open = [start]; g[start] = 0;
  const hf = (i) => { const x = i % W, y = (i / W) | 0; const dx = Math.abs(x - gi), dy = Math.abs(y - gj); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
  const f = new Float32Array(W * H).fill(1e9); f[start] = hf(start);
  let it = 0;
  while (open.length && it++ < maxIter) {
    let bi = 0; for (let k = 1; k < open.length; k++) if (f[open[k]] < f[open[bi]]) bi = k;
    const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (cur === goal) break;
    closed[cur] = 1;
    const cx = cur % W, cy = (cur / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || grid.moveBlocked(nx, ny)) continue;
      if (dx && dy && (grid.moveBlocked(cx + dx, cy) || grid.moveBlocked(cx, cy + dy))) continue;
      const ni = ny * W + nx; if (closed[ni]) continue;
      const c = g[cur] + (dx && dy ? 1.414 : 1) + (grid.tile(nx, ny) === '*' ? -0.05 : 0);
      if (c < g[ni]) { g[ni] = c; f[ni] = c + hf(ni); came[ni] = cur; if (!open.includes(ni)) open.push(ni); }
    }
  }
  if (came[goal] < 0) return null;
  const path = []; let c = goal;
  while (c !== start && c >= 0) { path.push({ x: (c % W) + 0.5, y: ((c / W) | 0) + 0.5 }); c = came[c]; }
  path.reverse();
  return path;
}

export class BotBrain {
  constructor(game, p) {
    this.g = game; this.p = p; this.lv = BOT_LEVELS[p.botLevel] || BOT_LEVELS.normal;
    this.h = HEROES[p.hero];
    this.thinkT = Math.random() * 0.2; this.path = null; this.pathGoal = null; this.pathT = 0;
    this.mem = new Map(); // enemy id -> {x,y,t}
    this.seenSince = new Map();
    this.strafeDir = Math.random() < 0.5 ? 1 : -1; this.strafeT = 0;
    this.out = { mx: 0, my: 0, tx: null, ty: null, fire: false, sup: false, dodge: false };
    this.stuck = { x: p.x, y: p.y, t: 0 };
    this.nudge = null;
    this.goal = null;
    this.target = null;
    this.mode = 'roam';
    this.noticed = new Map(); // projectile id -> time it gets noticed
  }

  update(dt) {
    const g = this.g, p = this.p, o = this.out;
    o.fire = false; o.sup = false; o.dodge = false;
    if (!p.alive) { this.path = null; return o; }
    this.thinkT -= dt; this.pathT -= dt; this.strafeT -= dt;
    if (this.thinkT <= 0) { this.thinkT = this.lv.think * (0.8 + Math.random() * 0.4); this.think(); }

    // close-range heroes chase the target's live position
    const T = this.target;
    if (this.mode === 'fight' && T && T.alive && this.preferredRange() < 2.5 && this.g.visibleTo(p.team, T)) {
      const lead = 0.25; this.setGoal(T.x + T.vx * lead, T.y + T.vy * lead, false);
    }
    // ---- movement ----
    let mx = 0, my = 0;
    if (this.goal) {
      const dir = this.steerTo(this.goal.x, this.goal.y);
      const d = hypot(this.goal.x - p.x, this.goal.y - p.y);
      const slow = this.goal.hold ? clamp((d - 0.3) / 1.2, 0, 1) : 1;
      mx += dir.x * slow; my += dir.y * slow;
    }
    // strafe while fighting
    if (this.target && this.mode === 'fight' && this.targetVisible) {
      if (this.strafeT <= 0) { this.strafeT = 0.5 + Math.random() * 0.9; if (Math.random() < 0.6) this.strafeDir *= -1; }
      const ax = this.target.x - p.x, ay = this.target.y - p.y, l = hypot(ax, ay) || 1;
      const sx = -ay / l * this.strafeDir, sy = ax / l * this.strafeDir;
      const k = 0.55 * this.lv.smart;
      if (!MOVE_BLOCK.has(g.grid.at(p.x + sx * 0.8, p.y + sy * 0.8))) { mx += sx * k; my += sy * k; } else this.strafeDir *= -1;
    }
    // dodge incoming shots
    const dv = this.dodgeVector();
    if (dv) { mx = mx * 0.35 + dv.x * 1.4; my = my * 0.35 + dv.y * 1.4; if (dv.urgent) o.dodge = true; }
    // keep a little space from teammates
    for (const q of g.players) {
      if (q === p || !q.alive || q.team !== p.team) continue;
      const dx = p.x - q.x, dy = p.y - q.y, d = hypot(dx, dy);
      if (d < 1.1 && d > 0.01) { mx += dx / d * 0.5 * (1.1 - d); my += dy / d * 0.5 * (1.1 - d); }
    }
    // unstick
    if (this.nudge && this.nudge.t > 0) { this.nudge.t -= dt; mx += this.nudge.x; my += this.nudge.y; }
    const want = hypot(mx, my);
    this.stuck.t += dt;
    if (this.stuck.t > 1.0) {
      const moved = hypot(p.x - this.stuck.x, p.y - this.stuck.y);
      if (want > 0.5 && moved < 0.25) { const a = Math.random() * Math.PI * 2; this.nudge = { x: Math.cos(a), y: Math.sin(a), t: 0.45 }; this.path = null; }
      this.stuck = { x: p.x, y: p.y, t: 0 };
    }
    // short-range heroes use the dodge roll to close the gap
    if (T && T.alive && this.mode === 'fight' && this.preferredRange() < 2.5 && p.dodgeCd <= 0 && !dv) {
      const d = hypot(T.x - p.x, T.y - p.y), R = this.h.attack.range;
      if (d > R * 0.9 && d < R + 2.6 && Math.random() < this.lv.smart * 0.08 && this.g.grid.walkLine(p.x, p.y, T.x, T.y, 0.3)) {
        mx = (T.x - p.x) / d; my = (T.y - p.y) / d; o.dodge = true;
      }
    }
    if (want > 1) { mx /= want; my /= want; }
    o.mx = mx; o.my = my;

    // ---- shooting ----
    this.aimAndShoot(dt);
    return o;
  }

  // ----- perception & decisions -----
  think() {
    const g = this.g, p = this.p, h = this.h;
    const now = g.time;
    // remember enemies we can see
    const visible = [];
    for (const q of g.players) {
      if (q.team === p.team || !q.alive) { this.seenSince.delete(q.id); continue; }
      if (g.visibleTo(p.team, q)) {
        visible.push(q); this.mem.set(q.id, { x: q.x, y: q.y, t: now });
        if (!this.seenSince.has(q.id)) this.seenSince.set(q.id, now);
      } else this.seenSince.delete(q.id);
    }
    for (const [id, m] of this.mem) if (now - m.t > 4) this.mem.delete(id);

    // pick a target
    let best = null, bs = 1e9;
    for (const q of visible) {
      const d = hypot(q.x - p.x, q.y - p.y);
      // ignore far-off enemies, unless they can already reach us
      if (d > Math.max(h.attack.range + 7, ((HEROES[q.hero] && HEROES[q.hero].attack.range) || 0) + 2)) continue;
      let s = d + 3.5 * (q.hp / q.maxHp);
      if (q.shards) s -= Math.min(6, q.shards * 0.8);
      if (g.ball && g.ball.carrier === q.id) s -= 5;
      if (g.mode === 'bounty') s -= (q.bounty - 2) * 0.6;
      if (q.human) s -= 0.3;
      if (this.target === q) s -= 1.2; // stickiness
      if (h.attack.type !== 'lob' && !g.grid.los(p.x, p.y, q.x, q.y)) s += 2.5;
      if (s < bs) { bs = s; best = q; }
    }
    // enemy turrets close by are worth shooting
    let turret = null;
    for (const t of g.turrets) if (t.team !== p.team && hypot(t.x - p.x, t.y - p.y) < h.attack.range + (t.r || 0) && (h.attack.type === 'lob' || g.grid.los(p.x, p.y, t.x, t.y))) turret = t;
    this.target = best || null;
    this.targetVisible = !!best;
    this.turret = !best ? turret : null;
    // Core Breach: if the enemy core is in reach and no enemy is, hit the core
    if (g.mode === 'core' && turret && turret.core && (!best || hypot(best.x - p.x, best.y - p.y) > h.attack.range * 0.6)) { this.turret = turret; this.target = null; this.targetVisible = false; }

    const hpF = p.hp / p.maxHp;
    const threat = visible.filter((q) => hypot(q.x - p.x, q.y - p.y) < 7).length;
    const allies = g.players.filter((q) => q !== p && q.alive && q.team === p.team && hypot(q.x - p.x, q.y - p.y) < 6).length;

    // retreat when hurt and outnumbered or losing the trade
    const tHp = best ? best.hp / best.maxHp : 1;
    let retreat = hpF < 0.33 && threat > 0 && !(best && tHp < 0.25 && hpF > 0.18);
    if (threat >= 2 + allies && hpF < 0.6) retreat = true;
    if (g.mode === 'shards' && p.shards >= 4 && threat > 0 && hpF < 0.55) retreat = true;
    if (g.mode === 'bounty' && p.bounty >= 5 && hpF < 0.5 && threat) retreat = true;
    if (this.lv.smart < 0.5 && Math.random() < 0.5) retreat = hpF < 0.2 && threat > 0;

    // storm overrides everything
    if (g.storm) {
      const dc = hypot(p.x - g.center.x, p.y - g.center.y);
      if (dc > g.storm.r - 1.5) { this.mode = 'storm'; this.setGoal(g.center.x + (Math.random() - 0.5) * 2, g.center.y + (Math.random() - 0.5) * 2); return; }
    }

    // Strike Ball: the carrier runs at the goal no matter what
    if (g.mode === 'ball' && g.ball && g.ball.carrier === p.id) {
      const G = g.goals[1 - p.team];
      this.mode = 'carry'; this.setGoal(G.cx, clamp(p.y, G.y0 + 0.7, G.y1 - 0.7));
      return;
    }
    if (retreat && !(g.mode === 'ball' && g.ball && g.ball.carrier == null && hypot(g.ball.x - p.x, g.ball.y - p.y) < 2.5)) {
      this.mode = 'retreat';
      const safe = this.safeSpot(visible);
      this.setGoal(safe.x, safe.y);
      return;
    }

    const obj = this.objective(visible);
    if (obj && obj.ball) { this.mode = 'objective'; this.setGoal(obj.x, obj.y, false); return; }
    // don't walk in alone against a crowd: wait for teammates
    const near = visible.filter((q) => hypot(q.x - p.x, q.y - p.y) < 8.5).length;
    const alliesWide = g.players.filter((q) => q !== p && q.alive && q.team === p.team && hypot(q.x - p.x, q.y - p.y) < 9).length;
    if (g.def.teams && this.lv.smart > 0.5 && near >= alliesWide + 2 && !(best && best.hp / best.maxHp < 0.3)) {
      this.mode = 'regroup';
      const home = this.homeSpot(), dx = home.x - p.x, dy = home.y - p.y, l = hypot(dx, dy) || 1;
      this.setGoal(p.x + dx / l * 3, p.y + dy / l * 3);
      return;
    }
    if (best) {
      const d = hypot(best.x - p.x, best.y - p.y);
      const melee = this.preferredRange() < 2.5;
      // short-range heroes can't stand still while a sniper plinks them: close in when we're inside their reach
      const theirReach = (HEROES[best.hero] && HEROES[best.hero].attack.range) || 0;
      const engageRange = melee ? Math.max(7.5, theirReach + 1.5) : h.attack.range + (this.objectiveUrgent ? 1 : 4);
      if (d < engageRange || !obj) {
        this.mode = 'fight';
        const want = this.preferredRange();
        const ax = p.x - best.x, ay = p.y - best.y, l = hypot(ax, ay) || 1;
        let gx = best.x + ax / l * want, gy = best.y + ay / l * want;
        // if we need a clear shot and don't have it, walk to the enemy
        if (h.attack.type !== 'lob' && !g.grid.los(p.x, p.y, best.x, best.y)) { gx = best.x; gy = best.y; }
        // keep near the objective if it matters
        if (obj && this.objectiveUrgent) { gx = gx * 0.6 + obj.x * 0.4; gy = gy * 0.6 + obj.y * 0.4; }
        this.setGoal(gx, gy, true);
        return;
      }
    }
    if (this.turret) { this.mode = 'fight'; this.setGoal(this.turret.x + (p.x - this.turret.x) * 0.6, this.turret.y + (p.y - this.turret.y) * 0.6, true); return; }
    if (obj) { this.mode = 'objective'; this.setGoal(obj.x, obj.y, obj.hold); return; }
    // hunt the last place we saw someone
    let lm = null, ld = 1e9;
    for (const m of this.mem.values()) { const d = hypot(m.x - p.x, m.y - p.y); if (d < ld) { ld = d; lm = m; } }
    this.mode = 'roam';
    if (lm) this.setGoal(lm.x, lm.y);
    else this.setGoal(g.center.x + Math.sin(g.time * 0.3 + p.id) * 4, g.center.y + Math.cos(g.time * 0.27 + p.id) * 3);
  }

  preferredRange() {
    const A = this.h.attack;
    if (A.type === 'slash') return 0.9;
    if (A.type === 'cone') return 1.7;
    if (this.p.hero === 'tusk') return 2.3;
    const hpF = this.p.hp / this.p.maxHp;
    return A.range * (hpF < 0.5 ? 0.92 : 0.75);
  }

  objective(visible) {
    const g = this.g, p = this.p; this.objectiveUrgent = false;
    const m = g.mode;
    const myStart = this.homeSpot();
    if (m === 'core') {
      const mine = g.core(p.team), theirs = g.core(1 - p.team);
      // defend: someone is hitting our core and we're not too far away
      const intruder = mine && visible.find((q) => hypot(q.x - mine.x, q.y - mine.y) < 6.5);
      if (intruder && hypot(p.x - mine.x, p.y - mine.y) < 13) { this.objectiveUrgent = true; return { x: intruder.x, y: intruder.y }; }
      if (theirs) {
        // stand at our attack range from their core, on our side of it
        const r = Math.max(1.2, Math.min(this.h.attack.range * 0.8, 6)), dx = p.x - theirs.x, dy = p.y - theirs.y, l = hypot(dx, dy) || 1;
        this.objectiveUrgent = l < r + 3;
        return { x: theirs.x + dx / l * r, y: theirs.y + dy / l * r, hold: true };
      }
    }
    if (m === 'shards') {
      // carry shards home when our team is counting down
      if (g.countdown && g.countdown.team === p.team && p.shards > 0) { this.objectiveUrgent = false; return { ...this.safeSpot(visible), hold: true }; }
      let bp = null, bd = 11;
      for (const pk of g.pickups) if (pk.kind === 'shard') { const d = hypot(pk.tx - p.x, pk.ty - p.y); if (d < bd) { bd = d; bp = pk; } }
      if (bp) { this.objectiveUrgent = bd < 4; return { x: bp.tx, y: bp.ty }; }
      // stop an enemy countdown at all costs
      if (g.countdown && g.countdown.team !== p.team) {
        let carrier = null, cs = 0; for (const q of g.players) if (q.team !== p.team && q.alive && q.shards > cs) { cs = q.shards; carrier = q; }
        if (carrier) { this.objectiveUrgent = true; const mm = this.mem.get(carrier.id); return mm ? { x: mm.x, y: mm.y } : { x: g.center.x, y: g.center.y }; }
      }
      if (p.shards >= 5) return { x: (myStart.x * 2 + g.center.x) / 3, y: (myStart.y * 2 + g.center.y) / 3, hold: true };
      const side = p.team === 0 ? -1.8 : 1.8;
      return { x: g.center.x + side + Math.sin(p.id * 7) * 0.8, y: g.center.y + Math.cos(p.id * 5) * 1.6, hold: true };
    }
    if (m === 'ball' && g.ball) {
      const B = g.ball, myG = g.goals[p.team], enG = g.goals[1 - p.team];
      if (B.carrier != null) {
        const c = g.byId(B.carrier);
        if (c && c.team === p.team) {
          // run ahead of the carrier to clear the way and be open for a pass
          const side = (p.id % 2 ? 1 : -1) * 2.2, ahead = this.preferredRange() > 4 ? -0.05 : 0.3;
          return { x: c.x + (enG.cx - c.x) * ahead, y: clamp(c.y + side, 1, g.grid.h - 1), hold: true };
        }
        this.objectiveUrgent = true;
        if (c) return { x: c.x, y: c.y };
      }
      // loose ball: the closest one or two of us go for it, the rest guard our goal
      const myD = hypot(B.x - p.x, B.y - p.y);
      let closer = 0;
      for (const q of g.players) if (q !== p && q.alive && q.team === p.team && hypot(B.x - q.x, B.y - q.y) < myD) closer++;
      const ranged = this.preferredRange() > 4;
      if (closer === 0 || (closer === 1 && myD < (ranged ? 3 : 7))) { this.objectiveUrgent = true; return { x: B.x + B.vx * 0.3, y: B.y + B.vy * 0.3, ball: true }; }
      if (ranged) {
        // cover the scramble from range, on our goal's side of the ball
        const dx = myG.cx - B.x, dy = myG.cy - B.y, l = hypot(dx, dy) || 1, r = Math.min(this.preferredRange(), 5.5);
        this.objectiveUrgent = true;
        return { x: B.x + dx / l * r + Math.sin(p.id * 5) * 1.5, y: B.y + dy / l * r + Math.cos(p.id * 3) * 1.5, hold: true };
      }
      const f = hypot(B.x - myG.cx, B.y - myG.cy) < 10 ? 0.35 : 0.55;
      return { x: myG.cx + (B.x - myG.cx) * f, y: myG.cy + (B.y - myG.cy) * f, hold: true };
    }
    if (m === 'zone') {
      const a = p.id * 2.4 + g.time * 0.15;
      this.objectiveUrgent = true;
      return { x: g.center.x + Math.cos(a) * 1.3, y: g.center.y + Math.sin(a) * 1.3, hold: true };
    }
    if (m === 'bounty') {
      if (p.bounty >= 5) return { x: (myStart.x + g.center.x) / 2, y: (myStart.y + g.center.y) / 2, hold: true };
      return null;
    }
    if (m === 'knockout') {
      const mates = g.players.filter((q) => q.team === p.team && q.alive && q !== p);
      let gx = g.center.x, gy = g.center.y;
      if (mates.length) { const cx = mates.reduce((s, q) => s + q.x, 0) / mates.length, cy = mates.reduce((s, q) => s + q.y, 0) / mates.length; gx = (cx * 2 + g.center.x) / 3; gy = (cy * 2 + g.center.y) / 3; }
      // no stand-offs: once a round has gone quiet for a while, the team pushes (together) toward
      // where an enemy was last seen, or the enemy's side, instead of both teams waiting for the storm
      if (this.lastFightT == null || g.roundT < this.lastFightT) this.lastFightT = 0; // new round
      if (this.target || p.combatT < 1) this.lastFightT = g.roundT;
      const quiet = g.roundT - this.lastFightT;
      if (quiet > 7) {
        let best = null, bd = Infinity;
        for (const [id, mm] of this.mem) { const q = g.byId(id); if (!q || !q.alive || g.time - mm.t > 12) continue; const d = hypot(mm.x - p.x, mm.y - p.y); if (d < bd) { bd = d; best = mm; } }
        const es = g.spawns[p.team === 0 ? 'b' : 'a'];
        const tgt = best || (es && es.length ? { x: es.reduce((s, q) => s + q.x, 0) / es.length, y: es.reduce((s, q) => s + q.y, 0) / es.length } : g.center);
        const k = Math.min(0.85, 0.35 + (quiet - 7) * 0.05);
        return { x: gx + (tgt.x - gx) * k, y: gy + (tgt.y - gy) * k };
      }
      return { x: gx, y: gy, hold: true };
    }
    if (m === 'showdown') {
      // duos: stay within reach of your partner (a duo that splits up gets picked off one by one)
      const mate = g.players.find((q) => q !== p && q.alive && q.team === p.team);
      const near = (x, y) => !mate || hypot(x - mate.x, y - mate.y) < 9;
      if (mate && hypot(mate.x - p.x, mate.y - p.y) > 8) { this.crate = null; this.objectiveUrgent = false; return { x: mate.x, y: mate.y }; }
      // power cubes on the ground first, then boxes
      let bp = null, bd = 9;
      for (const pk of g.pickups) if (pk.kind === 'cube') { const d = hypot(pk.tx - p.x, pk.ty - p.y); if (d < bd && this.inSafe(pk.tx, pk.ty) && near(pk.tx, pk.ty)) { bd = d; bp = pk; } }
      if (bp) { this.objectiveUrgent = bd < 3; return { x: bp.tx, y: bp.ty }; }
      let bc = null; bd = 16;
      for (const [i] of g.grid.crateHp) { if (this.badCrates && this.badCrates.get(i) > g.time) continue; const cx = i % g.grid.w + 0.5, cy = ((i / g.grid.w) | 0) + 0.5; const d = hypot(cx - p.x, cy - p.y); if (d < bd && this.inSafe(cx, cy) && near(cx, cy)) { bd = d; bc = { x: cx, y: cy }; } }
      if (bc) { this.crate = bc; const ax = p.x - bc.x, ay = p.y - bc.y, l = hypot(ax, ay) || 1; const r = Math.min(this.h.attack.range * 0.6, 2.2); return { x: bc.x + ax / l * r, y: bc.y + ay / l * r, hold: true }; }
      this.crate = null;
      if (mate) return { x: (mate.x + g.center.x) / 2 + Math.sin(p.id) * 1.5, y: (mate.y + g.center.y) / 2 + Math.cos(p.id) * 1.5, hold: true };
      return { x: g.center.x + Math.sin(p.id) * 3, y: g.center.y + Math.cos(p.id) * 3, hold: true };
    }
    return null;
  }

  inSafe(x, y) { const s = this.g.storm; return !s || hypot(x - this.g.center.x, y - this.g.center.y) < s.r - 2; }

  homeSpot() {
    const g = this.g, p = this.p;
    if (g.def.teams) { const l = p.team === 0 ? g.spawns.a : g.spawns.b; return l[Math.floor(l.length / 2)] || g.center; }
    return g.center;
  }

  safeSpot(visible) {
    const g = this.g, p = this.p;
    if (g.def.teams) {
      const h = this.homeSpot();
      return { x: (h.x * 3 + p.x) / 4, y: h.y + Math.sin(p.id) * 2 };
    }
    // away from enemies, toward the middle of the safe zone
    let ax = 0, ay = 0;
    for (const q of visible) { const dx = p.x - q.x, dy = p.y - q.y, d = hypot(dx, dy) || 1; ax += dx / d / d; ay += dy / d / d; }
    const l = hypot(ax, ay) || 1;
    let x = p.x + ax / l * 5, y = p.y + ay / l * 5;
    if (!this.inSafe(x, y)) { x = (x + g.center.x) / 2; y = (y + g.center.y) / 2; }
    return { x, y };
  }

  setGoal(x, y, hold) {
    const g = this.g;
    x = clamp(x, 0.6, g.grid.w - 0.6); y = clamp(y, 0.6, g.grid.h - 0.6);
    if (MOVE_BLOCK.has(g.grid.at(x, y))) { const f = g.grid.nearestFree(x, y); x = f.x; y = f.y; }
    this.goal = { x, y, hold };
    if (!this.pathGoal || hypot(this.pathGoal.x - x, this.pathGoal.y - y) > 1.2 || this.pathT <= 0 || !this.path) {
      this.path = astar(g.grid, this.p.x, this.p.y, x, y);
      this.pathGoal = { x, y }; this.pathT = 0.8;
    }
  }

  steerTo(gx, gy) {
    const p = this.p, grid = this.g.grid;
    let tx = gx, ty = gy;
    if (this.path && this.path.length) {
      // drop reached nodes
      while (this.path.length > 1 && hypot(this.path[0].x - p.x, this.path[0].y - p.y) < 0.55) this.path.shift();
      // look ahead to the furthest node we can walk straight to
      let pick = this.path[0];
      for (let k = Math.min(this.path.length - 1, 6); k >= 1; k--) {
        if (grid.walkLine(p.x, p.y, this.path[k].x, this.path[k].y, RULES.radius + 0.04)) { pick = this.path[k]; break; }
      }
      if (this.path.length === 1 && grid.walkLine(p.x, p.y, gx, gy)) pick = { x: gx, y: gy };
      tx = pick.x; ty = pick.y;
    }
    const dx = tx - p.x, dy = ty - p.y, d = hypot(dx, dy);
    if (d < 0.05) return { x: 0, y: 0 };
    return { x: dx / d, y: dy / d };
  }

  dodgeVector() {
    const g = this.g, p = this.p, lv = this.lv;
    let best = null, bt = 1e9;
    for (const pr of g.projectiles) {
      if (pr.team === p.team) continue;
      if (!this.noticed.has(pr.id)) this.noticed.set(pr.id, g.time + lv.react * (0.6 + Math.random() * 0.8) + (Math.random() > lv.dodge ? 9 : 0));
      if (g.time < this.noticed.get(pr.id)) continue;
      if (pr.kind === 'bolt') {
        const rx = p.x - pr.x, ry = p.y - pr.y, vv = pr.vx * pr.vx + pr.vy * pr.vy;
        const t = (rx * pr.vx + ry * pr.vy) / vv;
        if (t < 0 || t > 0.75) continue;
        const cx = pr.x + pr.vx * t - p.x, cy = pr.y + pr.vy * t - p.y;
        if (hypot(cx, cy) > RULES.radius + pr.width + 0.3) continue;
        if (pr.dist + Math.sqrt(vv) * t > pr.max + 0.3) continue;
        if (t < bt) {
          bt = t;
          const sp = Math.sqrt(vv); let nx = -pr.vy / sp, ny = pr.vx / sp;
          if (nx * -cx + ny * -cy < 0) { nx = -nx; ny = -ny; }
          if (MOVE_BLOCK.has(g.grid.at(p.x + nx, p.y + ny))) { nx = -nx; ny = -ny; }
          best = { x: nx, y: ny, urgent: t < 0.22 && lv.dodge > 0.5 && Math.random() < lv.dodge * 0.5 && (pr.dmg > 600 || pr.sup) };
        }
      } else {
        const rem = pr.T - pr.t; if (rem > 0.6) continue;
        const dx = p.x - pr.tx, dy = p.y - pr.ty, d = hypot(dx, dy);
        if (d < pr.radius + RULES.radius + 0.2) {
          if (rem < bt) { bt = rem; const l = d || 1; best = { x: dx / l || 1, y: dy / l, urgent: rem < 0.25 && Math.random() < lv.dodge * 0.4 }; }
        }
      }
    }
    if (this.noticed.size > 200) for (const id of [...this.noticed.keys()].slice(0, 100)) this.noticed.delete(id);
    return best;
  }

  aimAndShoot() {
    const g = this.g, p = this.p, h = this.h, o = this.out, lv = this.lv;
    o.tx = null; o.ty = null;
    if (g.ball && g.ball.carrier === p.id) { this.carryBall(); return; }
    let t = this.target;
    if (t && !t.alive) t = this.target = null;
    if (t && !g.visibleTo(p.team, t)) t = null;
    const A = h.attack;
    if (!t) {
      const tur = this.turret;
      if (tur && g.turrets.includes(tur)) { o.tx = tur.x; o.ty = tur.y; o.fire = p.ammo >= 1; return; }
      this.shootCrate();
      return;
    }
    const seen = this.seenSince.get(t.id);
    if (seen == null || g.time - seen < lv.react) return;
    const d = hypot(t.x - p.x, t.y - p.y);
    // lead the shot
    let speed = A.speed || 0, flight = 0;
    if (A.type === 'lob') flight = A.flight * (0.55 + 0.45 * Math.min(1, d / A.range));
    else if (speed) flight = d / speed;
    if (A.type === 'slash') flight = 0.05;
    const lead = lv.lead;
    let ax = t.x + t.vx * flight * lead, ay = t.y + t.vy * flight * lead;
    const err = gauss() * lv.aimErr;
    const a = Math.atan2(ay - p.y, ax - p.x) + err;
    const ad = hypot(ax - p.x, ay - p.y) * (1 + gauss() * lv.aimErr * 0.5);
    o.tx = p.x + Math.cos(a) * ad; o.ty = p.y + Math.sin(a) * ad;

    const los = A.type === 'lob' || g.grid.los(p.x, p.y, t.x, t.y);
    // flames spread out: wait until most of the cone will land
    const inRange = A.type === 'slash' ? d < A.range + 0.2 : d < A.range * (A.type === 'lob' ? 1.0 : A.type === 'cone' ? 0.78 : 0.97);
    // Showdown: an enemy too far to hit doesn't stop you breaking the box you're parked at
    if (!(los && inRange) && d > A.range * 1.2 && this.shootCrate()) return;
    if (los && inRange) {
      // keep a shot in reserve unless the kill is close
      const reserve = lv.smart > 0.6 && p.ammo < 1.6 && t.hp > A.dmg * (A.count || 1) * 1.2 && d > A.range * 0.6 && this.mode !== 'retreat';
      o.fire = !reserve || Math.random() < 0.12;
    }
    this.considerSuper(t, d, los);
  }

  // Showdown: break the power-cube box this bot is parked at. True when it's aiming at one.
  shootCrate() {
    const g = this.g, p = this.p, o = this.out, A = this.h.attack;
    let aimed = false;
    if (g.mode === 'showdown' && this.crate && g.grid.tile(Math.floor(this.crate.x), Math.floor(this.crate.y)) === 'C') {
      const d = hypot(this.crate.x - p.x, this.crate.y - p.y);
      if (d < A.range * 0.95 && (A.type === 'lob' || g.grid.los(p.x, p.y, this.crate.x + (p.x - this.crate.x) * 0.3 / d, this.crate.y + (p.y - this.crate.y) * 0.3 / d))) {
        o.tx = this.crate.x; o.ty = this.crate.y; o.fire = p.ammo >= 1.5 || (p.ammo >= 1 && Math.random() < 0.1);
        this.crateStall = null; aimed = true;
      } else if ((d < 3 || (this.goal && hypot(this.goal.x - p.x, this.goal.y - p.y) < 0.8)) && g.time - (this.crateStall ?? (this.crateStall = g.time)) > 1.5) {
        // parked next to a box it can't hit (another box or a wall in the way): try a different box
        (this.badCrates || (this.badCrates = new Map())).set(Math.floor(this.crate.y) * g.grid.w + Math.floor(this.crate.x), g.time + 20);
        this.crateStall = null; this.crate = null;
      }
    }
    return aimed;
  }

  // Strike Ball: shoot when the goal is open, pass when cornered
  carryBall() {
    const g = this.g, p = this.p, o = this.out, lv = this.lv, G = g.goals[1 - p.team];
    const gy = clamp(p.y + gauss() * 0.6, G.y0 + 0.7, G.y1 - 0.7), gx = G.cx;
    const d = hypot(gx - p.x, gy - p.y), clear = g.grid.los(p.x, p.y, gx, gy);
    o.tx = gx; o.ty = gy;
    // how crowded is the shooting lane?
    let blocked = 0, pressure = 0;
    for (const q of g.players) {
      if (!q.alive || q.team === p.team) continue;
      const qd = hypot(q.x - p.x, q.y - p.y); if (qd < 1.8) pressure++;
      const t = ((q.x - p.x) * (gx - p.x) + (q.y - p.y) * (gy - p.y)) / (d * d);
      if (t > 0 && t < 1 && Math.abs((q.x - p.x) * (gy - p.y) - (q.y - p.y) * (gx - p.x)) / d < 0.8) blocked++;
    }
    if (clear && d < (p.hp < p.maxHp * 0.4 && pressure ? 9 : 6.5) && (blocked === 0 || d < 2.5)) { o.fire = Math.random() < 0.4 + lv.smart * 0.6; return; }
    if (clear && d < 10.5 && p.superCharge >= 1 && blocked === 0) { o.sup = true; return; }
    if (pressure && lv.smart > 0.5) {
      // pass to an open teammate who's nearer the goal
      let best = null, bd = 1e9;
      for (const q of g.players) {
        if (q === p || !q.alive || q.team !== p.team) continue;
        const qd = hypot(q.x - p.x, q.y - p.y), qg = hypot(gx - q.x, gy - q.y);
        if (qd < 2 || qd > 7.5 || qg > d + 1 || !g.grid.los(p.x, p.y, q.x, q.y)) continue;
        if (qg < bd) { bd = qg; best = q; }
      }
      if (best) { o.tx = best.x + best.vx * 0.4; o.ty = best.y + best.vy * 0.4; o.fire = true; return; }
      if (clear && d < 9) o.fire = true;
    }
  }

  considerSuper(t, d, los) {
    const g = this.g, p = this.p, h = this.h, o = this.out, S = h.super;
    if (p.superCharge < 1) return;
    const smart = this.lv.smart;
    if (Math.random() > 0.35 + smart * 0.65) return;
    let use = false;
    switch (S.type) {
      case 'lance': use = los && d < S.range * 0.9; break;
      case 'charge': use = d < 5.2 && g.grid.walkLine(p.x, p.y, t.x, t.y, 0.2) && (t.hp < S.dmg * 1.6 || p.hp > p.maxHp * 0.5); break;
      case 'megabomb': use = d < S.range * 0.95; break;
      case 'ring': use = g.players.filter((q) => q.alive && q.team !== p.team && hypot(q.x - p.x, q.y - p.y) < S.radius * 0.85).length >= 1; break;
      case 'whirlpool': use = d < S.range * 0.9; break;
      case 'leap': use = d < S.range * 0.9 && (t.hp < S.dmg * 1.5 || p.hp > p.maxHp * 0.55); break;
      case 'turret': use = d < 7.5; if (use) { const a = Math.atan2(t.y - p.y, t.x - p.x); o.tx = p.x + Math.cos(a) * 2; o.ty = p.y + Math.sin(a) * 2; } break;
      case 'totem': {
        const hurt = g.players.filter((q) => q.alive && q.team === p.team && q.hp < q.maxHp * 0.65 && hypot(q.x - p.x, q.y - p.y) < 5);
        use = hurt.length > 0 && d < 7;
        if (use) { o.tx = (hurt[0].x + p.x) / 2; o.ty = (hurt[0].y + p.y) / 2; }
        break;
      }
    }
    if (use) o.sup = true;
  }
}
