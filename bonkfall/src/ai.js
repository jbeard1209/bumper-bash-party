// CPU fighters. They read the match state and press buttons like a player would.
// Levels: 1 Easy, 2 Normal, 3 Hard, 4 Expert. Higher levels react faster, space better,
// punish mistakes, combo, edge-guard, tech, parry and recover smartly.
import { BTN } from './sim.js';
import { moveInfo } from './fighters.js';

const LV = {
  1: { think: 20, react: 24, aggro: 0.35, mistake: 0.25, parry: 0, tech: 0.1, shield: 0.2, edge: 0, combo: 0.1, di: 0.2 },
  2: { think: 13, react: 16, aggro: 0.5, mistake: 0.1, parry: 0.04, tech: 0.4, shield: 0.45, edge: 0.3, combo: 0.4, di: 0.5 },
  3: { think: 6, react: 10, aggro: 0.85, mistake: 0.04, parry: 0.18, tech: 0.7, shield: 0.65, edge: 0.6, combo: 0.75, di: 0.8 },
  4: { think: 3, react: 7, aggro: 0.95, mistake: 0.0, parry: 0.4, tech: 0.92, shield: 0.8, edge: 0.85, combo: 0.95, di: 1 },
};
const ZONERS = new Set(['lumen', 'wren', 'mortis']);

const infoCache = new WeakMap();
function info(m) { if (!infoCache.has(m)) infoCache.set(m, moveInfo(m)); return infoCache.get(m); }

export class Bot {
  constructor(level) {
    this.lv = LV[level] || LV[2];
    this.level = level;
    this.plan = [];
    this.thinkT = 0;
    this.target = null;
    this.waitT = 0;
    this.out = { x: 0, y: 0, held: 0, press: 0 };
    this.mood = Math.random();
  }

  act(m, f) {
    const o = this.out;
    o.press = 0;
    const r = Math.random;
    if (f.out) { o.x = o.y = 0; o.held = 0; return o; }
    // keep holding buttons from a running plan
    if (this.plan.length && !['hitstun', 'grabbed', 'stunned', 'ledge'].includes(f.state)) {
      const step = this.plan.shift();
      o.x = step.x ?? o.x; o.y = step.y ?? 0; o.held = step.held || 0; o.press = step.press || 0;
      return o;
    }
    this.plan.length = 0;
    o.held = 0; o.y = 0;

    // ----- reflexes that ignore thinking time -----
    if (f.state === 'hitstun' || f.state === 'tumble') return this.survive(m, f, o);
    if (f.state === 'grabbed') { o.press = r() < 0.5 ? BTN.ATK : BTN.JUMP; o.x = r() < 0.5 ? -1 : 1; return o; }
    if (f.state === 'stunned') { o.press = r() < 0.6 ? BTN.ATK : 0; o.x = (r() - 0.5) * 2; return o; }
    if (f.state === 'down') { if (r() < 0.12) { o.press = BTN.ATK; o.x = r() < 0.5 ? 0 : (r() < 0.5 ? -1 : 1); } return o; }
    if (f.state === 'respawn') { if (f.t > 25 + r() * 60) o.y = -1; return o; }
    if (f.state === 'ledge') return this.ledge(m, f, o);
    if (f.state === 'grabbing') return this.throwPick(m, f, o);

    const stage = m.plats[0];
    const main = this.mainBounds(m);
    // offstage = not above any solid ground (stages like Red Dust Outpost and Windmill Isles have pits
    // between their islands, so 'inside the outer edges' is not the same as 'safe')
    const overSolid = main.solids.some((p) => f.x > p.x0 - 0.3 && f.x < p.x1 + 0.3 && f.y > p.y - 0.5)
      || m.plats.some((p) => !p.solid && (!p.move || p.move.ax < 1) && f.x > p.x0 && f.x < p.x1 && f.y > p.y - 0.2 && f.y < p.y + 4);
    const offstage = !f.ground && !overSolid;
    if (offstage && !['attack', 'dodge'].includes(f.state)) return this.recover(m, f, o, main);
    if (f.state === 'helpless') { o.x = Math.sign((main.x0 + main.x1) / 2 - f.x); return o; }
    void stage;

    // ----- defense: react to incoming attacks and shots -----
    const threat = this.threat(m, f);
    if (threat && ['idle', 'run', 'crouch', 'shield', 'air', 'land'].includes(f.state)) {
      const d = this.defend(m, f, o, threat);
      if (d) return d;
    }
    if (f.state === 'shield') {
      // let go of shield once safe, or punish out of shield
      const t = this.pickTarget(m, f);
      if (t && Math.abs(t.x - f.x) < 1.6 && this.isPunishable(t) && r() < this.lv.combo) { o.held = BTN.GUARD; o.press = BTN.ATK; return o; }
      if (threat && r() < 0.9) { o.held = BTN.GUARD; return o; }
      o.held = 0; return o;
    }

    // hazards: get away from geysers and hands
    const hz = this.hazardDodge(m, f);
    if (hz !== null) { o.x = hz; if (f.ground && r() < 0.05) o.press = BTN.JUMP; return o; }

    if (--this.thinkT > 0 && f.state !== 'idle' && f.state !== 'run') return this.drift(m, f, o);
    this.thinkT = this.lv.think + Math.floor(r() * 4);
    if (r() < this.lv.mistake) { this.thinkT += 10; o.x = (r() - 0.5) * 2; return o; }

    // grab items when nothing better to do
    const tgt = this.pickTarget(m, f);
    this.target = tgt;
    if (!f.item) {
      const it = m.items.find((i) => i.holder === null && i.ground && Math.abs(i.x - f.x) < 6 && Math.abs(i.y - f.y) < 1.5);
      if (it && (!tgt || Math.abs(tgt.x - f.x) > 3.5)) {
        if (Math.abs(it.x - f.x) < 0.9 && !it.auto) { o.press = BTN.ATK; return o; }
        o.x = Math.sign(it.x - f.x); return o;
      }
    } else if (tgt) {
      const dx = tgt.x - f.x, dy = tgt.y - f.y;
      if (f.item.kind === 'bomb' && Math.abs(dx) < 9 && Math.abs(dy) < 3) { o.x = Math.sign(dx); o.press = BTN.ATK; return o; }
      if (f.item.kind === 'blaster' && Math.abs(dy) < 1 && Math.abs(dx) < 12) { if (Math.sign(dx) !== f.face) { o.x = Math.sign(dx); return o; } o.press = BTN.ATK; return o; }
      if (f.item.kind === 'mallet' && Math.abs(dx) < 2.2 && Math.abs(dy) < 1.5) { o.x = Math.sign(dx); o.press = BTN.ATK; return o; }
    }

    // hot zone: stand in it
    if (m.mode === 'zone' && m.zone) {
      const z = m.zone;
      const inZone = Math.abs(f.x - z.x) < z.w / 2 - 0.3 && Math.abs(f.y - z.y) < 0.5;
      const zoneFight = tgt && Math.abs(tgt.x - z.x) < z.w / 2 + 1.5 && Math.abs(tgt.y - z.y) < 2;
      if (!inZone && !(zoneFight && Math.abs(tgt.x - f.x) < 2.5)) return this.goTo(m, f, o, z.x, z.y);
      if (inZone && !zoneFight) { o.x = 0; return o; }
    }

    if (!tgt) return this.goTo(m, f, o, (main.x0 + main.x1) / 2, main.y);
    return this.offense(m, f, o, tgt, main);
  }

  mainBounds(m) {
    const solids = m.plats.filter((p) => p.solid && p.ledge);
    let x0 = 99, x1 = -99, y = solids.length ? solids[0].y : 0;
    for (const p of solids) { x0 = Math.min(x0, p.x0); x1 = Math.max(x1, p.x1); }
    return { x0, x1, y, solids };
  }

  pickTarget(m, f) {
    let best = null, bs = -1e9;
    for (const v of m.fighters) {
      if (v === f || v.out || v.state === 'respawn' || (m.cfg.teams && v.team === f.team)) continue;
      const d = Math.hypot(v.x - f.x, (v.y - f.y) * 1.4);
      let s = -d * 1.0 + v.percent * 0.02;
      if (v === this.target) s += 2; // stick with a target
      if (v.lastHit === f.id) s += 0.5;
      if (f.lastHit === v.id && m.frame - f.lastHitF < 300) s += 1.5; // revenge
      if (m.mode === 'zone' && m.zone && Math.abs(v.x - m.zone.x) < m.zone.w) s += 3;
      // leader focus a little (keeps games close)
      const c = m.catchup(v); if (c.leader) s += 1.2;
      if (s > bs) { bs = s; best = v; }
    }
    return best;
  }

  isPunishable(t) {
    if (t.state === 'land' || t.state === 'stunned' || t.state === 'down' || t.state === 'getup') return true;
    if (t.state === 'attack' && t.mdef) { const i = info(t.mdef); if (i && t.mt > (t.mdef.hits?.length ? t.mdef.hits[t.mdef.hits.length - 1].f[1] : 0) && t.mdef.len - t.mt > 8) return true; }
    if (t.state === 'dodge' && t.t > t.dodgeInv[1] && t.dodgeLen - t.t > 5) return true;
    return false;
  }

  // incoming danger in the next few frames
  threat(m, f) {
    const L = this.lv;
    for (const v of m.fighters) {
      if (v === f || v.out || (m.cfg.teams && v.team === f.team)) continue;
      if (v.state !== 'attack' || !v.mdef || !v.mdef.hits) continue;
      if (v.mt < L.react * 0.5) continue; // didn't "see" it yet
      const mi = info(v.mdef); if (!mi) continue;
      const rel = (f.x - v.x) * v.face, ry = f.y - v.y;
      if (rel + 0.5 < mi.minX - 0.8 || rel - 0.5 > mi.maxX + 0.8 || ry + 1.8 < mi.minY - 0.5 || ry > mi.maxY + 0.5) continue;
      const lastActive = Math.max(...v.mdef.hits.map((h) => h.f[1]));
      if (v.mt > lastActive) continue;
      return { kind: 'melee', v, framesTo: Math.max(0, mi.start - v.mt + (v.mdef.charge && v.mt <= v.mdef.charge ? 6 : 0)) };
    }
    for (const p of m.projs) {
      if (p.owner === f.id || (m.cfg.teams && p.team === f.team)) continue;
      const dx = f.x - p.x, dy = f.y + 0.9 - p.y;
      const toward = Math.sign(p.vx) === Math.sign(dx) || Math.abs(dx) < 1;
      if (!toward || Math.abs(dy) > 1.6) continue;
      const t = Math.abs(dx) / Math.max(1, Math.abs(p.vx)) * 60;
      if (t < 18 + L.react) return { kind: 'proj', p, framesTo: t };
    }
    return null;
  }

  defend(m, f, o, th) {
    const L = this.lv, r = Math.random;
    if (r() > L.shield + 0.1) return null;
    if (th.kind === 'proj') {
      if (f.def.specials.d.type === 'reflect' && th.framesTo < 14 && r() < 0.6) { o.y = -1; o.press = BTN.SPEC; return o; }
      if (f.ground && r() < 0.5) { o.press = BTN.JUMP; o.held = BTN.JUMP; return o; }
      if (f.ground) { o.held = BTN.GUARD; if (f.state !== 'shield') o.press = BTN.GUARD; return o; }
      return null;
    }
    if (f.def.specials.d.type === 'counter' && th.framesTo > 3 && th.framesTo < 14 && r() < L.parry + 0.1) { o.y = -1; o.press = BTN.SPEC; return o; }
    if (!f.ground) {
      if (th.framesTo < 6 && !f.airDodge && r() < 0.5) { o.press = BTN.GUARD; o.x = Math.sign(f.x - th.v.x); return o; }
      return null;
    }
    // perfect parry: shield right before impact
    if (r() < L.parry) {
      if (th.framesTo <= 3) { o.held = BTN.GUARD; o.press = BTN.GUARD; return o; }
      o.x = 0; return o; // wait for the right moment
    }
    const roll = r();
    if (roll < 0.55 || th.framesTo < 4) { o.held = BTN.GUARD; if (f.state !== 'shield') o.press = BTN.GUARD; return o; }
    if (roll < 0.75) { o.press = BTN.GUARD; o.x = Math.sign(f.x - th.v.x) * (r() < 0.5 ? -1 : 1); return o; }
    o.press = BTN.JUMP; o.held = BTN.JUMP; return o;
  }

  survive(m, f, o) {
    const L = this.lv, r = Math.random;
    const B = m.stage.blast;
    // DI toward the middle of the stage, perpendicular to the launch
    if (r() < L.di) {
      const a = (f.lastAngle || 45) * Math.PI / 180;
      const toCenter = Math.sign(-f.x) || 1;
      // perpendicular option closest to "up and in"
      const p1 = [-Math.sin(a), Math.cos(a)], p2 = [Math.sin(a), -Math.cos(a)];
      const sc = (p) => p[0] * toCenter + p[1] * 0.6;
      const p = sc(p1) > sc(p2) ? p1 : p2;
      o.x = p[0]; o.y = p[1];
    }
    // tech when about to hit the ground
    if (f.ly < -3 || f.vy < -3) {
      const top = m.groundBelow(f.x, f.y + 0.2);
      if (top !== null && f.y - top < 1.4 && r() < L.tech) o.press = BTN.GUARD;
    }
    if (f.state === 'tumble') {
      // in tumble we can act: jump back if offstage
      const main = this.mainBounds(m);
      if (f.x < main.x0 || f.x > main.x1 || f.y < main.y) return this.recover(m, f, o, main);
    }
    void B;
    return o;
  }

  recover(m, f, o, main) {
    const r = Math.random;
    // nearest ledge
    let best = null, bd = 1e9;
    for (const p of main.solids) for (const s of [-1, 1]) {
      const ex = s < 0 ? p.x0 : p.x1;
      const d = Math.hypot(ex - f.x, p.y - f.y);
      if (d < bd) { bd = d; best = { x: ex, y: p.y, s }; }
    }
    if (!best) return o;
    // below the ledge: aim a little outside the platform so we come up beside it, not into its underside
    const tx = f.y < best.y - 0.5 ? best.x + best.s * 0.8 : best.x;
    const dx = tx - f.x, dy = best.y - f.y;
    o.x = Math.sign(dx) || 1;
    const sp = f.def.specials;
    // mix up timing a bit at high level so it isn't easy to edge-guard
    if (f.jumps > 0 && (dy > -0.5 || f.vy < -6) && f.vy < 2 && r() < 0.6) { o.press = BTN.JUMP; o.held = BTN.JUMP; return o; }
    if (f.st.float && f.jumps === 0 && dy < 1.5 && f.floatLeft > 0 && Math.abs(dx) > 1.5) { o.held = BTN.JUMP; }
    // side special for distance
    if (Math.abs(dx) > 4.5 && !f.sideUsed && dy < 2 && sp.s.type === 'lunge' && f.vy < 3) { o.press = BTN.SPEC; o.x = Math.sign(dx); o.y = 0; return o; }
    // up special when we are low or out of jumps
    if (!f.upUsed && f.jumps === 0 && (dy > 1.2 || Math.abs(dx) > 3.5) && f.vy < 1) {
      o.press = BTN.SPEC;
      if (sp.u.type === 'blink' || sp.u.aim) { const l = Math.hypot(dx, dy + 1) || 1; o.x = dx / l; o.y = Math.max(0.55, (dy + 1) / l); }
      else { o.y = 1; o.x = Math.sign(dx) * 0.6; }
      return o;
    }
    if (!f.airDodge && f.jumps === 0 && f.upUsed && Math.abs(dx) < 4 && dy < 1 && dy > -3 && r() < 0.3) { const l = Math.hypot(dx, dy) || 1; o.press = BTN.GUARD; o.x = dx / l; o.y = dy / l; return o; }
    return o;
  }

  ledge(m, f, o) {
    const r = Math.random;
    if (this.waitT <= 0) this.waitT = 4 + Math.floor(r() * (this.level >= 3 ? 30 : 50));
    if (--this.waitT > 0) return o;
    const toward = f.face;
    const enemyNear = m.fighters.some((v) => v !== f && !v.out && (!m.cfg.teams || v.team !== f.team) && Math.abs(v.x - f.x) < 2.6 && Math.abs(v.y - (f.y + 1.5)) < 1.5);
    const k = r();
    if (enemyNear) {
      if (k < 0.4) { o.press = BTN.JUMP; return o; }
      if (k < 0.7) { o.press = BTN.GUARD; return o; }
      o.press = BTN.ATK; return o;
    }
    if (k < 0.55) { o.x = toward; return o; }
    if (k < 0.8) { o.press = BTN.JUMP; return o; }
    o.press = BTN.GUARD; return o;
  }

  throwPick(m, f, o) {
    const r = Math.random;
    const v = f.grabbed;
    if (!v) return o;
    if (f.t < 8 && r() < 0.4) { o.press = BTN.ATK; return o; }
    const B = m.stage.blast;
    const backDist = f.face > 0 ? f.x - B.l : B.r - f.x;
    const frontDist = f.face > 0 ? B.r - f.x : f.x - B.l;
    if (v.percent > 110 && backDist < frontDist) { o.x = -f.face; return o; }
    if (v.percent > 110) { o.x = f.face; return o; }
    if (v.percent < 60 && r() < this.lv.combo) { o.y = -1; this.plan = [{}, {}, {}, { press: BTN.JUMP, held: BTN.JUMP }, { held: BTN.JUMP }, {}, {}, { press: BTN.ATK, y: 1 }]; return o; }
    if (r() < 0.5) o.y = 1; else o.x = -f.face;
    return o;
  }

  hazardDodge(m, f) {
    for (const g of m.hz.gey) if (Math.abs(g.x - f.x) < 1.6) return Math.sign(f.x - g.x) || 1;
    for (const t of m.traps) {
      if ((t.kind === 'hands' && t.t < t.delay + 8 && Math.abs(t.x - f.x) < 1.6 && t.owner !== f.id)) return Math.sign(f.x - t.x) || 1;
      if ((t.kind === 'curse' || t.kind === 'snare' || t.kind === 'smoke') && t.owner !== f.id && Math.abs(t.x - f.x) < 1.4 && Math.abs(t.y - f.y) < 1 && f.ground) { this.plan = [{ press: BTN.JUMP, held: BTN.JUMP, x: Math.sign(t.x - f.x) || 1 }, { held: BTN.JUMP, x: Math.sign(t.x - f.x) || 1 }]; return null; }
    }
    if (m.hz.wind > 0) { const main = this.mainBounds(m); const edge = m.hz.windDir > 0 ? main.x1 - f.x : f.x - main.x0; if (edge < 3) return -m.hz.windDir; }
    return null;
  }

  // is there something to stand on at x, not far below y?
  footing(m, x, y) {
    return m.plats.some((p) => x > p.x0 + 0.1 && x < p.x1 - 0.1 && p.y <= y + 0.3 && p.y > y - 2.5);
  }
  // nearest platform top reachable by a running double jump in direction dir
  landingAhead(m, f, dir) {
    let best = null;
    for (const p of m.plats) {
      const near = dir > 0 ? p.x0 - f.x : f.x - p.x1;
      if (near < 0.2 || near > 6.5 || p.y > f.y + 3.5 || p.y < f.y - 3) continue;
      if (best === null || near < best) best = near;
    }
    return best;
  }

  goTo(m, f, o, x, y) {
    const dx = x - f.x, dy = y - f.y;
    o.x = Math.abs(dx) > 0.4 ? Math.sign(dx) : 0;
    if (f.ground && dy > 1 && Math.abs(dx) < 4.5) { o.press = BTN.JUMP; o.held = BTN.JUMP; if (dy > 3.4) this.plan = [{ held: BTN.JUMP, x: o.x }, ...Array(14).fill({ held: BTN.JUMP, x: o.x }), { press: BTN.JUMP, held: BTN.JUMP, x: o.x }]; }
    if (f.ground && dy < -0.8 && !f.ground.solid && Math.abs(dx) < 3) { o.y = -1; }
    if (!f.ground && dy > 1.5 && f.jumps > 0 && f.vy < 0) { o.press = BTN.JUMP; }
    return o;
  }

  drift(m, f, o) {
    const t = this.target;
    if (t && !f.ground) o.x = Math.sign(t.x - f.x) * 0.8;
    else o.x = 0;
    return o;
  }

  // can move `m` hit target t if started now?
  inRange(f, mv, t, faceOverride = null, slack = 0.25) {
    const mi = info(mv); if (!mi) return false;
    const face = faceOverride ?? f.face;
    const s = mi.start / 60;
    const px = t.x + (t.vx + t.lx) * s * 0.8, py = t.y + (t.vy + t.ly) * s * 0.6;
    const myx = f.x + (f.vx || 0) * s * 0.5;
    const rx = (px - myx) * face, ry = py - f.y;
    return rx + 0.45 + slack >= mi.minX && rx - 0.45 - slack <= mi.maxX && ry + 1.75 >= mi.minY && ry <= mi.maxY + slack;
  }

  wouldKO(m, f, mv, t) {
    if (!mv.hits) return false;
    const h = mv.hits.reduce((a, b) => (b.g > a.g ? b : a));
    const wf = 200 / (t.st.weight + 100);
    const p = t.percent + h.d;
    const kb = h.b + h.g * (p / 100) * wf * (1 + h.d / 60);
    const B = m.stage.blast;
    const a = (f.face > 0 ? h.a : 180 - h.a) * Math.PI / 180;
    const dist = kb * 0.22;
    const ex = t.x + Math.cos(a) * dist, ey = t.y + Math.sin(a) * dist;
    return ex < B.l + 2 || ex > B.r - 2 || ey > B.t - 2 || (h.a === 270 && t.y < m.plats[0].y - 1);
  }

  offense(m, f, o, t, main) {
    const L = this.lv, r = Math.random;
    const dx = t.x - f.x, dy = t.y - f.y;
    const adx = Math.abs(dx);
    const dir = Math.sign(dx) || f.face;
    const mv = f.def.moves, sp = f.def.specials;
    const tOff = !t.ground && !main.solids.some((p) => t.x > p.x0 - 0.5 && t.x < p.x1 + 0.5 && t.y > p.y - 1);

    // edge-guard
    if (tOff && r() < L.edge) {
      const edgeX = t.x < main.x0 ? main.x0 : main.x1;
      const atEdge = Math.abs(f.x - edgeX) < 1.6;
      if (f.ground && !atEdge) { o.x = Math.sign(edgeX - f.x); return o; }
      if (f.ground && atEdge) {
        if (adx < 2.6 && dy > -1.6 && dy < 2) { o.x = 0; o.y = -1; o.press = BTN.HEAVY; this.thinkT = 20; return o; }
        if (ZONERS.has(f.def.key) && adx < 10 && Math.abs(dy) < 2.5) { o.x = Math.sign(dx); o.press = BTN.SPEC; return o; }
        if (this.level >= 3 && dy > -3 && dy < 1.5 && adx < 5 && f.jumps > 0) {
          // jump out and swat them
          const away = Math.sign(dx) !== f.face;
          this.plan = [{ press: BTN.JUMP, held: BTN.JUMP, x: dir }, { held: BTN.JUMP, x: dir }, { x: dir }, { x: dir }, { x: dir }, { press: BTN.ATK, x: away ? -f.face : f.face }];
          return o;
        }
        o.x = 0; return o;
      }
    }

    // punish & combos
    const punish = this.isPunishable(t) || t.state === 'hitstun' && t.hitstun > 8;
    if (f.ground) {
      const face = dir;
      const cands = [];
      const add = (key, kind, w) => { const mvx = mv[key]; if (mvx && this.inRange(f, mvx, t, face)) cands.push({ key, kind, w, mv: mvx }); };
      add('jab', 'a', 1); add('ftilt', 'a', 1.2); add('utilt', 'a', t.percent < 70 ? 1.4 : 0.8); add('dtilt', 'a', 1);
      add('fsmash', 'h', punish ? 2 : 0.5); add('usmash', 'h', punish ? 1.6 : 0.4); add('dsmash', 'h', punish ? 1.2 : 0.35);
      if (f.state === 'run' && Math.abs(f.vx) > f.st.run * 0.6) add('dash', 'a', 1.3);
      for (const c of cands) {
        if (this.wouldKO(m, { ...f, face }, c.mv, t)) c.w += c.kind === 'h' ? 3 : 1.5;
        if (c.kind === 'h' && !punish && t.state === 'shield') c.w *= 0.2;
      }
      // grab shields and campers
      if (adx < 1.5 && Math.abs(dy) < 0.6 && (t.state === 'shield' || (punish && t.percent > 90 && r() < 0.3))) cands.push({ key: 'grab', kind: 'g', w: t.state === 'shield' ? 4 : 1 });
      if (cands.length && r() < L.aggro + (punish ? 0.3 : 0)) {
        let tot = 0; for (const c of cands) tot += c.w;
        let k = r() * tot, pick = cands[0];
        for (const c of cands) { k -= c.w; if (k <= 0) { pick = c; break; } }
        o.x = 0; o.y = 0;
        if (pick.key === 'grab') { o.held = BTN.GUARD; o.press = BTN.ATK; o.x = face; return o; }
        const dirX = pick.key === 'ftilt' || pick.key === 'fsmash' || pick.key === 'dash' ? face : 0;
        if (f.face !== face && dirX === 0) { o.x = face; this.plan = [{ x: 0 }]; } // turn first
        o.x = dirX || o.x;
        if (pick.key === 'utilt' || pick.key === 'usmash') o.y = 1;
        if (pick.key === 'dtilt' || pick.key === 'dsmash') o.y = -1;
        o.press = pick.kind === 'h' ? BTN.HEAVY : BTN.ATK;
        if (pick.kind === 'h') { const hold = punish && t.state === 'down' ? 18 : (r() < 0.3 ? Math.floor(r() * 20) : 0); this.plan = Array(hold).fill({ held: BTN.HEAVY, x: 0, y: o.y }); o.held = BTN.HEAVY; }
        // combo follow-ups
        if (pick.key === 'utilt' && t.percent < 80 && r() < L.combo) this.plan = [...Array(14).fill({}), { press: BTN.JUMP, held: BTN.JUMP }, { held: BTN.JUMP }, {}, {}, { press: BTN.ATK, y: 1 }];
        this.thinkT = (pick.mv?.len || 20) - 4;
        return o;
      }
      // aerial approach: short hop + aerial if target is in front a bit far or above
      if (adx < 3.4 && adx > 1.4 && Math.abs(dy) < 1.2 && r() < L.aggro * 0.5) {
        const which = r() < 0.7 ? { x: dir } : { x: 0 };
        this.plan = [{ x: dir }, { x: dir }, { x: dir }, { x: dir }, { press: BTN.ATK, ...which }];
        o.press = BTN.JUMP; o.x = dir; f.face = f.face; return o;
      }
      if (dy > 1.4 && adx < 2.4 && t.state !== 'respawn') {
        // target above: jump + up air
        this.plan = [{ held: BTN.JUMP }, { held: BTN.JUMP }, { held: BTN.JUMP }, { held: BTN.JUMP }, ...Array(Math.min(16, Math.floor(dy * 3))).fill({ held: BTN.JUMP, x: dir * 0.5 }), { press: BTN.ATK, y: 1 }];
        o.press = BTN.JUMP; o.held = BTN.JUMP; return o;
      }
      // ranged pokes
      if (adx > 4 && Math.abs(dy) < 1.6 && r() < (ZONERS.has(f.def.key) ? 0.5 : 0.15) * L.aggro) {
        const s = sp.n;
        if (s.type === 'proj' || s.type === 'charge' && adx < 5) { if (f.face !== dir) { o.x = dir; return o; } o.press = BTN.SPEC; if (s.chargeMax && r() < 0.4) this.plan = Array(Math.floor(r() * 40)).fill({ held: BTN.SPEC }); o.held = BTN.SPEC; return o; }
      }
      if (adx > 3 && adx < 7 && Math.abs(dy) < 1.2 && r() < 0.12 * L.aggro && sp.s && sp.s.type !== 'erupt' && sp.s.type !== 'proj') { o.x = dir; o.press = BTN.SPEC; return o; }
      if (sp.s.type === 'erupt' && adx > 3.5 && adx < 5.5 && Math.abs(dy) < 1 && r() < 0.3) { o.x = dir; o.press = BTN.SPEC; return o; }
      if (sp.d.type === 'trap' && adx > 5 && r() < 0.05) { o.y = -1; o.press = BTN.SPEC; return o; }
      if (sp.s.type === 'proj' && adx > 4 && adx < 10 && r() < 0.15) { o.x = dir; o.press = BTN.SPEC; return o; }
      // spacing: zoners keep distance
      if (ZONERS.has(f.def.key) && adx < 3 && r() < 0.35 && !punish) {
        if (Math.sign(-dx) * f.x < main.x1 - 3) { o.x = -dir; return o; }
      }
      // approach (but not off the edge)
      const nextX = f.x + dir * 1.2;
      if (nextX < main.x0 + 0.5 && dir < 0 || nextX > main.x1 - 0.5 && dir > 0) { if (dy > 0.5) return this.goTo(m, f, o, t.x, t.y); o.x = 0; return o; }
      // a pit between here and the target (Drawbridge Keep, Red Dust Outpost): hop across to the next platform
      if (f.ground && adx > 1.5 && !this.footing(m, nextX, f.y)) {
        const land = this.landingAhead(m, f, dir);
        if (land !== null) { o.x = dir; o.press = BTN.JUMP; o.held = BTN.JUMP; this.plan = [...Array(10).fill({ held: BTN.JUMP, x: dir }), { press: BTN.JUMP, held: BTN.JUMP, x: dir }, ...Array(10).fill({ x: dir })]; return o; }
        o.x = 0; return o;
      }
      if (adx > 1.0) { o.x = dir; }
      if (dy > 1.0) return this.goTo(m, f, o, t.x, t.y);
      if (dy < -1 && f.ground && !f.ground.solid) { o.y = -1; return o; }
      // wait a moment / shield bait at higher levels
      if (adx <= 1.2 && r() < 0.3) { o.held = BTN.GUARD; o.press = BTN.GUARD; this.plan = Array(6 + Math.floor(r() * 10)).fill({ held: BTN.GUARD }); return o; }
      return o;
    }
    // in the air: aerials when in range
    if (f.state === 'air' || f.state === 'tumble') {
      const tries = [['nair', 0], ['fair', f.face], ['bair', -f.face], ['uair', 0], ['dair', 0]];
      for (const [key, xd] of tries) {
        const m2 = mv[key];
        if (!m2 || !this.inRange(f, m2, t, f.face, 0.35)) continue;
        if (r() > L.aggro + (punish ? 0.25 : 0)) break;
        if (key === 'dair' && f.y < main.y + 2 && f.x > main.x0 && f.x < main.x1 && r() < 0.5) continue;
        o.press = BTN.ATK; o.x = xd; o.y = key === 'uair' ? 1 : key === 'dair' ? -1 : 0;
        this.thinkT = m2.len - 6;
        return o;
      }
      o.x = adx > 0.6 ? dir : 0;
      if (dy > 1.2 && f.jumps > 0 && f.vy < 2 && r() < 0.3) o.press = BTN.JUMP;
      if (dy < -1.5 && f.vy < 1 && !f.ff && f.x > main.x0 && f.x < main.x1 && r() < 0.3) o.y = -1;
      return o;
    }
    return o;
  }
}
