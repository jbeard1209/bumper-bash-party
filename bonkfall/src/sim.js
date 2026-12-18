// Bonkfall match simulation. Pure logic, no rendering: runs at a fixed 60 steps per second.
// The host's browser runs this; online guests only send inputs and draw snapshots.
import { FIGHTER_BY_KEY, THROWS } from './fighters.js';
import { STAGE_BY_KEY, platOffset } from './stages.js';

export const BTN = { JUMP: 1, ATK: 2, HEAVY: 4, SPEC: 8, GUARD: 16, TAUNT: 32 };
export const blankInput = () => ({ x: 0, y: 0, held: 0, press: 0 });

const HALF_W = 0.36, HEIGHT = 1.75, DT = 1 / 60;
const SHIELD_MAX = 50;
const BUF = 7; // input buffer frames
const deg = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sign = (v) => (v < 0 ? -1 : 1);

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const ITEM_KINDS = [
  { kind: 'melon', w: 3, auto: true },
  { kind: 'pepper', w: 2, auto: true },
  { kind: 'feather', w: 2, auto: true },
  { kind: 'bubble', w: 2, auto: true },
  { kind: 'bomb', w: 3 },
  { kind: 'blaster', w: 2 },
  { kind: 'mallet', w: 2 },
];

export class Match {
  constructor(cfg) {
    this.cfg = cfg;
    this.stage = STAGE_BY_KEY[cfg.stage] || STAGE_BY_KEY.castle;
    this.rand = rng(cfg.seed || (Date.now() & 0xffffffff));
    this.frame = 0;
    this.events = [];
    this.projs = []; this.items = []; this.traps = []; this.zonesFx = [];
    this.nextId = 1;
    this.grav = this.stage.grav || 1;
    this.plats = this.stage.plats.map((p, i) => ({ ...p, i, bx0: p.x0, bx1: p.x1, by: p.y, dx: 0, dy: 0 }));
    this.mode = cfg.mode || 'stock';
    this.timeLeft = (cfg.time || 0) * 60; // 0 = no limit
    this.over = false; this.winner = null; this.countdown = 150; // 3-2-1-go
    this.hz = { // hazards state
      windT: this.stage.wind ? this.stage.wind.every : 0, wind: 0, windDir: 1,
      handsT: this.stage.hands ? this.stage.hands.every : 0,
      geyT: this.stage.geysers ? this.stage.geysers.every : 0, gey: [],
    };
    this.zone = null;
    if (this.mode === 'zone') { this.zoneTarget = cfg.zoneTarget || 40; this.zoneT = 0; this.moveZone(); }
    this.itemT = 600;
    this.hazardF = { id: -1, x: 0, y: 0, face: 1, team: -2, st: { comboHeat: false, weight: 100 }, def: { key: 'hazard' }, power: 0, surge: 0, percent: 0, dealt: 0, charge: 0, heat: 0, rehit: {}, hitSet: new Set() };
    this.fighters = cfg.players.map((p, i) => this.makeFighter(p, i));
  }

  makeFighter(p, i) {
    const def = FIGHTER_BY_KEY[p.fighter] || FIGHTER_BY_KEY.rowan;
    const sp = this.stage.spawns[i % this.stage.spawns.length];
    return {
      id: i, name: p.name, def, st: def.stats, team: this.cfg.teams ? p.team : i, slot: i, cpu: p.cpu || 0, color: p.color,
      x: sp[0], y: sp[1] + 0.01, vx: 0, vy: 0, lx: 0, ly: 0, face: sp[0] > 0 ? -1 : 1,
      ground: null, jumps: def.stats.jumps - 1, airDodge: false, sideUsed: false, upUsed: false, ff: false,
      state: 'idle', t: 0, move: null, mdef: null, mt: 0, hitSet: new Set(), rehit: {}, jab: 0, charge: 0,
      percent: 0, stocks: this.mode === 'stock' ? (this.cfg.stocks || 3) : 99, score: 0, kos: 0, falls: 0, dealt: 0, taken: 0,
      hitlag: 0, hitstun: 0, tumble: false, invuln: 0, intang: 0, shield: SHIELD_MAX, shieldT: 0, stun: 0,
      lastHit: null, lastHitF: -999, ledge: null, ledgeCD: 0, ledgeGrabs: 0, dropT: 0, prevY: 0,
      b: { jump: 0, atk: 0, heavy: 0, spec: 0, guard: 0, taunt: 0 }, held: 0, inX: 0, inY: 0,
      item: null, power: 0, feather: 0, bubble: false, surge: 0, heat: 0, heatT: 0, floatLeft: def.stats.float || 0,
      respawnT: 0, out: false, grabbed: null, grabber: null, grabT: 0, pendingKb: null, stillT: 0, dodgeStale: 0, place: 0,
      counterHit: null, charged: 0, hideWeapon: 0, zonePts: 0, flash: 0,
    };
  }

  ev(e) { this.events.push(e); }

  // ---------- main step ----------
  step(inputs) {
    this.events.length = 0;
    if (this.over) { this.frame++; return; }
    this.frame++;
    if (this.countdown > 0) {
      this.countdown--;
      if (this.countdown % 50 === 0 && this.countdown > 0) this.ev({ e: 'count', n: this.countdown / 50 });
      if (this.countdown === 0) this.ev({ e: 'go' });
      // fighters can't move yet, but do settle on the ground
      for (const f of this.fighters) this.physics(f, blankInput(), true);
      return;
    }
    if (this.timeLeft > 0) { this.timeLeft--; if (this.timeLeft === 0) return this.finish(); }
    this.updatePlatforms();
    this.updateHazards();
    this.updateItems();
    const fs = this.fighters;
    for (const f of fs) this.readInput(f, inputs[f.id] || blankInput());
    for (const f of fs) {
      if (f.out) continue;
      if (f.hitlag > 0) {
        f.hitlag--;
        if (f.hitlag === 0 && f.pendingKb) this.launch(f);
        continue;
      }
      this.update(f);
    }
    this.updateProjs();
    this.updateTraps();
    this.resolveHits();
    for (const f of fs) if (!f.out) this.checkBlast(f);
    this.updateMode();
  }

  readInput(f, inp) {
    const prevHeld = f.held;
    f.prevY = f.inY;
    f.inX = clamp(inp.x || 0, -1, 1); f.inY = clamp(inp.y || 0, -1, 1);
    const pressed = (inp.press || 0) | (inp.held & ~prevHeld);
    f.held = inp.held || 0;
    for (const k of ['jump', 'atk', 'heavy', 'spec', 'guard', 'taunt']) if (f.b[k] > 0) f.b[k]--;
    if (pressed & BTN.JUMP) f.b.jump = BUF;
    if (pressed & BTN.ATK) f.b.atk = BUF;
    if (pressed & BTN.HEAVY) f.b.heavy = BUF;
    if (pressed & BTN.SPEC) f.b.spec = BUF;
    if (pressed & BTN.GUARD) f.b.guard = BUF + 3;
    if (pressed & BTN.TAUNT) f.b.taunt = BUF;
    f.anyPress = pressed;
  }

  // ---------- per-fighter state machine ----------
  update(f) {
    f.t++;
    if (f.invuln > 0) f.invuln--;
    if (f.intang > 0) f.intang--;
    if (f.ledgeCD > 0) f.ledgeCD--;
    if (f.dropT > 0) f.dropT--;
    if (f.power > 0) f.power--;
    if (f.feather > 0) f.feather--;
    if (f.heatT > 0 && --f.heatT === 0) f.heat = 0;
    if (f.dodgeStale > 0) f.dodgeStale--;
    if (f.hideWeapon > 0) f.hideWeapon--;
    if (f.flash > 0) f.flash--;
    if (f.state !== 'shield' && f.shield < SHIELD_MAX) f.shield = Math.min(SHIELD_MAX, f.shield + 0.09);
    const moving = Math.abs(f.vx) > 0.5 || !f.ground;
    f.stillT = moving ? 0 : f.stillT + 1;
    const inp = { x: f.inX, y: f.inY };

    switch (f.state) {
      case 'respawn': {
        f.vx = f.vy = f.lx = f.ly = 0;
        if (f.t > 150 || (f.t > 20 && (f.anyPress || Math.abs(inp.x) > 0.5 || inp.y < -0.5))) { this.setState(f, 'air'); f.invuln = 100; }
        return;
      }
      case 'grabbed': {
        const g = f.grabber;
        if (!g || g.state !== 'grabbing') { this.setState(f, 'air'); f.grabber = null; return; }
        f.x = g.x + g.face * 0.75; f.y = g.y; f.face = -g.face; f.vx = f.vy = 0;
        if (f.anyPress || Math.abs(inp.x - (f._lastMashX || 0)) > 0.8) g.grabT -= 5;
        f._lastMashX = inp.x;
        return;
      }
      case 'grabbing': return this.updateGrab(f, inp);
      case 'ledge': return this.updateLedge(f, inp);
    }

    if (f.state === 'hitstun') {
      f.hitstun--;
      if (f.b.guard) f.techBuf = 12; else if (f.techBuf > 0) f.techBuf--;
      if (f.hitstun <= 0) this.setState(f, f.ground ? 'idle' : (f.tumble ? 'tumble' : 'air'));
      this.physics(f, inp);
      return;
    }
    if (f.state === 'stunned') {
      f.stun--; if (f.anyPress) f.stun -= 2;
      if (f.stun <= 0) this.setState(f, f.ground ? 'idle' : 'air');
      this.physics(f, inp);
      return;
    }
    if (f.state === 'down') {
      if (f.t > 14 && (f.anyPress || Math.abs(inp.x) > 0.5 || inp.y > 0.5) || f.t > 70) {
        this.setState(f, 'getup'); f.intang = 22;
        if (Math.abs(inp.x) > 0.5) { f.getupDir = sign(inp.x); }
        else f.getupDir = 0;
      }
      this.physics(f, inp); return;
    }
    if (f.state === 'getup' || f.state === 'tech') {
      const len = f.state === 'tech' ? 22 : 28;
      if (f.getupDir) f.vx = f.getupDir * 6; else f.vx *= 0.8;
      if (f.t >= len) { this.setState(f, 'idle'); f.vx = 0; }
      this.physics(f, inp); return;
    }
    if (f.state === 'climb') {
      const len = f.climbAtk ? 30 : 22;
      if (f.climbAtk && f.t >= 14 && f.t <= 18) this.activeBox(f, { x: 0.9, y: 0.6, r: 0.75, d: 7, a: 40, b: 22, g: 26 }, 'ledgeatk');
      if (f.t === Math.floor(len * 0.6)) { f.x = f.climbX; f.y = f.climbY; f.ground = f.climbPlat; }
      if (f.t >= len) { this.setState(f, 'idle'); f.climbAtk = false; }
      return;
    }
    if (f.state === 'land') {
      f.vx *= 0.8;
      if (f.t >= f.landLag) this.setState(f, 'idle');
      this.physics(f, inp); return;
    }
    if (f.state === 'jumpsquat') {
      if (f.t >= 4) {
        const full = (f.held & BTN.JUMP) || f.cpu;
        const short = !full || f.shortHop;
        f.vy = f.st.jump * (short ? 0.68 : 1);
        f.ground = null; this.setState(f, 'air');
        f.vx = clamp(f.vx + inp.x * 2, -f.st.run, f.st.run);
        this.ev({ e: 'jump', id: f.id, x: f.x, y: f.y });
      }
      this.physics(f, inp); return;
    }
    if (f.state === 'shield') {
      f.shieldT++;
      f.shield -= 0.13;
      if (f.shield <= 0) return this.shieldBreak(f);
      if (f.shieldStun > 0) { f.shieldStun--; f.vx *= 0.88; this.physics(f, inp); return; }
      if (f.b.jump) { f.b.jump = 0; this.setState(f, 'jumpsquat'); return; }
      if (f.b.atk) { f.b.atk = 0; return this.startMove(f, 'grab'); }
      if (Math.abs(inp.x) > 0.6 && (f.b.guard || Math.abs(f._prevShX || 0) < 0.6)) { return this.startDodge(f, 'roll', sign(inp.x)); }
      if (inp.y < -0.6 && f.prevY > -0.6) return this.startDodge(f, 'spot', 0);
      f._prevShX = inp.x;
      if (!(f.held & BTN.GUARD) && f.t > 4) { this.setState(f, 'idle'); f.endlag = 6; }
      f.vx *= 0.85;
      this.physics(f, inp); return;
    }
    if (f.state === 'dodge') return this.updateDodge(f, inp);
    if (f.state === 'attack') return this.updateMove(f, inp);
    if (f.state === 'helpless') {
      this.airDrift(f, inp, 0.6);
      this.physics(f, inp);
      this.tryLedge(f);
      return;
    }
    if (f.state === 'taunt') { f.vx *= 0.8; if (f.t > 70) this.setState(f, 'idle'); this.physics(f, inp); return; }

    // actionable states: idle, run, crouch, air, tumble
    if (f.endlag > 0) { f.endlag--; }
    if (f.ground) this.groundActions(f, inp); else this.airActions(f, inp);
  }

  setState(f, s) {
    f.state = s; f.t = 0;
    if (s === 'idle' || s === 'air' || s === 'helpless' || s === 'tumble') { f.move = null; f.mdef = null; }
    if (s !== 'hitstun') f.tumble = s === 'tumble';
  }

  groundActions(f, inp) {
    f.airDodge = false; f.sideUsed = false; f.upUsed = false; f.jumps = f.st.jumps - 1 + (f.feather ? 1 : 0); f.ff = false; f.ledgeGrabs = 0;
    f.floatLeft = f.st.float || 0;
    const ax = Math.abs(inp.x);
    if (f.endlag > 0) { f.vx *= 0.8; this.physics(f, inp); return; }
    // items
    if (f.b.atk && !f.item) { const it = this.nearItem(f); if (it && !it.auto) { f.b.atk = 0; this.pickItem(f, it); return; } }
    if (f.b.heavy && f.item) { f.b.heavy = 0; this.throwItem(f, inp); return; }
    if (f.b.guard && ax > 0.6) { f.b.guard = 0; return this.startDodge(f, 'roll', sign(inp.x)); }
    if (f.held & BTN.GUARD) {
      if (f.b.atk) { f.b.atk = 0; return this.startMove(f, 'grab'); }
      if (inp.y < -0.6 && f.b.guard) { f.b.guard = 0; return this.startDodge(f, 'spot', 0); }
      this.setState(f, 'shield'); f.shieldT = 0; f.b.guard = 0; return;
    }
    if (f.b.jump) { f.b.jump = 0; f.shortHop = false; this.setState(f, 'jumpsquat'); return; }
    if (f.b.spec) { f.b.spec = 0; return this.startSpecial(f, inp); }
    if (f.b.atk) {
      f.b.atk = 0;
      if (f.item && this.useItem(f, inp)) return;
      if (f.state === 'run' && Math.abs(f.vx) > f.st.run * 0.6 && ax > 0.5) return this.startMove(f, 'dash');
      if (inp.y > 0.5) return this.startMove(f, 'utilt');
      if (inp.y < -0.5) return this.startMove(f, 'dtilt');
      if (ax > 0.4) { f.face = sign(inp.x); return this.startMove(f, 'ftilt'); }
      f.jab = 0; return this.startMove(f, 'jab');
    }
    if (f.b.heavy) {
      f.b.heavy = 0;
      if (f.item && f.item.kind === 'mallet') return this.useItem(f, inp, true);
      if (inp.y > 0.5) return this.startMove(f, 'usmash');
      if (inp.y < -0.5) return this.startMove(f, 'dsmash');
      if (ax > 0.3) f.face = sign(inp.x);
      return this.startMove(f, 'fsmash');
    }
    if (f.b.taunt) { f.b.taunt = 0; this.setState(f, 'taunt'); this.ev({ e: 'taunt', id: f.id }); return; }
    // drop through soft platforms
    if (inp.y < -0.6 && f.prevY > -0.6 && f.ground && !f.ground.solid) {
      f.dropT = 12; f.ground = null; this.setState(f, 'air'); f.vy = -2; this.physics(f, inp); return;
    }
    const ice = this.stage.ice;
    if (inp.y < -0.6 && ax < 0.5) {
      if (f.state !== 'crouch') this.setState(f, 'crouch');
      f.vx = approach(f.vx, 0, ice ? 0.15 : 1.2);
    } else if (ax > 0.25) {
      const target = inp.x * (ax > 0.75 ? f.st.run : f.st.walk);
      if (f.state !== 'run') this.setState(f, 'run');
      f.face = sign(inp.x);
      f.vx = approach(f.vx, target, ice ? 0.25 : 1.6);
    } else {
      if (f.state !== 'idle') this.setState(f, 'idle');
      f.vx = approach(f.vx, 0, ice ? 0.12 : 1.4);
    }
    this.physics(f, inp);
  }

  airActions(f, inp) {
    if (f.state !== 'air' && f.state !== 'tumble') this.setState(f, 'air');
    if (f.b.atk && !f.item) { const it = this.nearItem(f); if (it && !it.auto) { f.b.atk = 0; this.pickItem(f, it); } }
    if (f.b.heavy && f.item) { f.b.heavy = 0; this.throwItem(f, inp); return; }
    if (f.b.jump && f.jumps > 0) {
      f.b.jump = 0; f.jumps--;
      f.vy = f.st.djump * (f.feather ? 1.1 : 1); f.ly *= 0.3; f.lx *= 0.6; f.ff = false;
      f.vx = inp.x * f.st.air;
      if (Math.abs(inp.x) > 0.3) f.face = sign(inp.x);
      this.setState(f, 'air'); f.djumpT = 1;
      this.ev({ e: 'djump', id: f.id, x: f.x, y: f.y });
    }
    if (f.b.guard && !f.airDodge) { f.b.guard = 0; return this.startDodge(f, 'air', 0, inp); }
    if (f.b.spec) { f.b.spec = 0; return this.startSpecial(f, inp); }
    if (f.b.atk || f.b.heavy) {
      f.b.atk = 0; f.b.heavy = 0;
      if (f.item && this.useItem(f, inp)) return;
      if (inp.y > 0.5 && Math.abs(inp.y) >= Math.abs(inp.x)) return this.startMove(f, 'uair');
      if (inp.y < -0.5 && Math.abs(inp.y) >= Math.abs(inp.x)) return this.startMove(f, 'dair');
      if (Math.abs(inp.x) > 0.4) return this.startMove(f, sign(inp.x) === f.face ? 'fair' : 'bair');
      return this.startMove(f, 'nair');
    }
    // fast fall
    if (inp.y < -0.6 && f.prevY > -0.6 && f.vy <= 1.5) f.ff = true;
    // float
    if (f.st.float && (f.held & BTN.JUMP) && f.vy <= 0 && f.floatLeft > 0 && f.jumps === 0 && !f.b.jump) { f.floatLeft--; f.vy = 0; f.floating = true; } else f.floating = false;
    this.airDrift(f, inp, 1);
    this.physics(f, inp);
    this.tryLedge(f);
  }

  airDrift(f, inp, mult) {
    const target = inp.x * f.st.air * mult;
    if (Math.abs(inp.x) > 0.2) f.vx = approach(f.vx, target, f.st.airAcc);
    else f.vx = approach(f.vx, 0, 0.12);
  }

  // ---------- moves ----------
  startMove(f, key) {
    const m = f.def.moves[key] || (key === 'grab' ? GRAB : null);
    if (!m) return;
    if (key === 'jab') {
      const chain = ['jab', 'jab2', 'jab3'];
      key = chain[Math.min(f.jab, 2)];
    }
    const def = key === 'grab' ? GRAB : f.def.moves[key];
    f.state = 'attack'; f.t = 0; f.move = key; f.mdef = def; f.mt = 0; f.hitSet.clear(); f.rehit = {}; f.charge = 0; f.special = false;
    f.turned = false;
    if (def.slide) f.vx = f.face * f.st.run * def.slide;
    this.ev({ e: 'swing', id: f.id, heavy: /smash/.test(key) });
  }

  startSpecial(f, inp) {
    let k = 'n';
    if (inp.y > 0.5 && Math.abs(inp.y) >= Math.abs(inp.x) * 0.8) k = 'u';
    else if (inp.y < -0.5 && Math.abs(inp.y) >= Math.abs(inp.x)) k = 'd';
    else if (Math.abs(inp.x) > 0.4) k = 's';
    const sp = f.def.specials[k];
    if (!sp) return;
    if (k === 's' && !f.ground && sp.airOnce && f.sideUsed) { k = 'n'; }
    const def = f.def.specials[k];
    if (k === 'u' && f.upUsed && !f.ground) return; // one recovery per airtime
    if (k === 's') { f.face = sign(inp.x); if (!f.ground && def.airOnce) f.sideUsed = true; }
    if (k === 'u') f.upUsed = true;
    if (def.once && this.projs.some((p) => p.owner === f.id && p.onceKey === def.once)) { return; }
    f.state = 'attack'; f.t = 0; f.move = 'sp_' + k; f.mdef = def; f.mt = 0; f.hitSet.clear(); f.rehit = {}; f.charge = 0; f.special = true;
    f.spAim = [inp.x, inp.y]; f.slamLanded = false; f.counterHit = null; f.fired = 0;
    if (def.type === 'rise' || def.type === 'lunge' || def.type === 'blink') f.ly *= 0.3;
    this.ev({ e: 'special', id: f.id, k, type: def.type });
  }

  updateMove(f, inp) {
    const m = f.mdef;
    const T = f.mt;
    // smash charge hold
    if (m.charge && T === m.charge && (f.held & BTN.HEAVY) && f.charge < 60) {
      f.charge++; f.vx *= 0.85; this.physics(f, inp); if (f.charge === 1) this.ev({ e: 'charge', id: f.id });
      return;
    }
    if (f.special) { if (this.updateSpecial(f, inp) === 'done') return; }
    else {
      // aerial: allow drift, land lag
      if (!f.ground) { this.airDrift(f, inp, 0.85); if (inp.y < -0.6 && f.prevY > -0.6 && f.vy <= 1.5) f.ff = true; }
      else f.vx = approach(f.vx, 0, m.slide ? 0.35 : 1.0);
      if (m.turn && !f.turned && T >= (m.hits[0].f[1] + 2)) { /* bair keeps facing */ }
      for (const h of m.hits) if (T >= h.f[0] && T <= h.f[1]) this.activeBox(f, h, f.move);
      // jab chain
      if (m.cancel && T >= m.cancel && f.b.atk && f.ground && Math.abs(f.inX) < 0.4 && Math.abs(f.inY) < 0.5) {
        f.b.atk = 0; f.jab++; return this.startMove(f, 'jab');
      }
    }
    f.mt++;
    const wasGround = !!f.ground;
    this.physics(f, inp);
    if (f.state !== 'attack') return;
    if (!wasGround && f.ground && !f.special) {
      // landed during an aerial
      const lag = (m.land || 4);
      if (f.mt < m.len - 2) { this.setState(f, 'land'); f.landLag = lag; this.ev({ e: 'land', id: f.id, x: f.x, y: f.y }); }
      else this.setState(f, 'idle');
      return;
    }
    if (f.mt >= m.len) {
      if (f.special && m.type === 'rise' && !f.ground) { this.setState(f, 'helpless'); return; }
      if (f.special && m.type === 'blink' && !f.ground) { this.setState(f, 'helpless'); return; }
      if (f.special && m.type === 'slam' && !f.ground && !f.slamLanded) { f.mt = m.len - 1; if (++f.slamExtra > 70) this.setState(f, 'helpless'); return; }
      this.setState(f, f.ground ? 'idle' : 'air');
      if (f.move === 'grab') f.endlag = 4;
    }
    if (!f.special && f.ground === null && wasGround && f.state === 'attack' && f.move !== 'dash') {
      // walked off mid ground attack: keep going in air
    }
  }

  updateSpecial(f, inp) {
    const m = f.mdef, T = f.mt;
    switch (m.type) {
      case 'proj': {
        if (m.chargeMax && T === m.fire - 1 && (f.held & BTN.SPEC) && f.charge < m.chargeMax) { f.charge++; f.mt--; f.vx *= 0.85; if (!f.ground) f.vy = Math.max(f.vy, -2); break; }
        const burst = m.burst || 1;
        for (let i = 0; i < burst; i++) {
          if (T === m.fire + i * (m.burstGap || 0)) {
            const p = { ...m.proj };
            if (m.chargeMax && f.charge > 0) { const k = f.charge / m.chargeMax; p.r += (m.chargeProj.r - p.r) * k; p.d += (m.chargeProj.d - p.d) * k; p.b += (m.chargeProj.b - p.b) * k; p.g += (m.chargeProj.g - p.g) * k; p.charged = k; }
            if (m.quickdraw) p.speed *= 1 + Math.min(f.stillT, 120) / 200;
            const spread = burst > 1 ? (i - (burst - 1) / 2) * 7 : 0;
            this.spawnProj(f, p, spread, m.once);
            if (m.hideWeapon) f.hideWeapon = 999;
          }
        }
        if (!f.ground) { f.vy = Math.max(f.vy, f.vy - 0.0); this.airDrift(f, inp, 0.5); } else f.vx = approach(f.vx, 0, 1);
        break;
      }
      case 'lunge': {
        if (T >= m.from && T <= m.to) { f.vx = f.face * m.speed; f.vy = 0; f.ff = false; }
        else if (T > m.to) f.vx *= 0.85;
        else f.vx *= 0.7;
        if (m.armor && T >= m.armor[0] && T <= m.armor[1]) f.armorT = 2;
        if (m.intangible && T >= m.intangible[0] && T <= m.intangible[1]) f.intang = 2;
        if (m.hit && T >= m.hit.f[0] && T <= m.hit.f[1]) this.activeBox(f, m.hit, f.move);
        if (m.last && T >= m.last.f[0] && T <= m.last.f[1]) this.activeBox(f, m.last, f.move + 'L');
        if (T < m.from) { f.vy = Math.max(f.vy, -1); }
        if (!f.ground && T > m.to) { this.airDrift(f, inp, 0.5); this.tryLedge(f); }
        if (T > m.to + 4 && !f.ground) { f.mt++; this.physics(f, inp); this.setState(f, 'air'); return 'done'; }
        break;
      }
      case 'rise': {
        if (T < m.from) { f.vx *= 0.8; f.vy = Math.max(f.vy * 0.5, -1); }
        if (T === m.from) {
          if (m.aim) {
            let ax = f.spAim[0], ay = f.spAim[1];
            if (Math.hypot(ax, ay) < 0.4) { ax = 0; ay = 1; }
            const l = Math.hypot(ax, ay); ax /= l; ay /= l;
            f.vx = ax * m.vy * 0.85; f.vy = ay * m.vy; if (Math.abs(ax) > 0.2) f.face = sign(ax);
          } else {
            f.vy = m.vy * (this.grav < 1 ? 0.92 : 1); f.vx = f.inX * m.vx; if (Math.abs(f.inX) > 0.3) f.face = sign(f.inX);
          }
          f.ground = null; f.ff = false;
          if (m.fireDown) { this.spawnProj(f, { ...m.fireDown }, 0, null, -90); this.spawnProj(f, { ...m.fireDown }, 0, null, -110); this.spawnProj(f, { ...m.fireDown }, 0, null, -70); }
          this.ev({ e: 'rise', id: f.id });
        }
        if (T > m.from) {
          if (m.sustain && T < m.from + m.sustain) f.vy = Math.max(f.vy, m.vy * 0.55);
          if (m.float && T > m.from + 8) f.vy = Math.max(f.vy, 1.5);
          if (!m.aim) f.vx = approach(f.vx, f.inX * m.vx, 0.35);
          if (T > m.from + 10) this.tryLedge(f);
        }
        if (m.hit && T >= m.hit.f[0] && T <= m.hit.f[1]) this.activeBox(f, m.hit, f.move);
        if (m.last && T >= m.last.f[0] && T <= m.last.f[1]) this.activeBox(f, m.last, f.move + 'L');
        if (f.ground && T > m.from + 4) { this.setState(f, 'land'); f.landLag = 12; return 'done'; }
        break;
      }
      case 'blink': {
        if (T < m.vanish[0]) { f.vx *= 0.7; f.vy = Math.max(f.vy * 0.6, -1); }
        if (T >= m.vanish[0] && T <= m.vanish[1]) { f.intang = 2; f.vanished = true; f.vx = 0; f.vy = 0; }
        if (T === m.vanish[0] + 2) {
          let ax = f.spAim[0], ay = f.spAim[1];
          if (Math.hypot(ax, ay) < 0.4) { ax = 0; ay = 1; }
          const l = Math.hypot(ax, ay); ax /= l; ay /= l;
          this.ev({ e: 'blink', id: f.id, x: f.x, y: f.y });
          f.x += ax * m.dist; f.y += ay * m.dist;
          // don't end inside solid ground
          for (const p of this.plats) if (p.solid && f.x > p.x0 - HALF_W && f.x < p.x1 + HALF_W && f.y < p.y && f.y > p.y - p.h - HEIGHT) f.y = p.y + 0.01;
          f.ground = null; if (Math.abs(ax) > 0.2) f.face = sign(ax);
          this.ev({ e: 'blink', id: f.id, x: f.x, y: f.y });
        }
        if (T > m.vanish[1]) { f.vanished = false; this.tryLedge(f); }
        if (T < m.vanish[0] || T > m.vanish[1]) break;
        f.mt++; return 'done';
      }
      case 'counter': {
        f.vx *= 0.8;
        if (f.counterHit) {
          const c = f.counterHit;
          if (T === c.at + 1) this.ev({ e: 'counter', id: f.id, x: f.x, y: f.y });
          if (T >= c.at + 4 && T <= c.at + 7) this.activeBox(f, { x: 1.0, y: 1.0, r: 1.0, d: c.d, a: 38, b: c.b, g: c.g, fx: 'heavy' }, f.move + 'C');
          if (T > c.at + 26) { this.setState(f, f.ground ? 'idle' : 'air'); f.mt++; return 'done'; }
        }
        if (!f.ground) f.vy = Math.max(f.vy, -3);
        break;
      }
      case 'reflect': {
        f.vx *= 0.8; if (!f.ground) f.vy = Math.max(f.vy, -2);
        if (T >= m.window[0] && T <= m.window[1]) {
          f.reflecting = true;
          for (const p of this.projs) {
            if (p.owner === f.id || p.dead) continue;
            if (Math.hypot(p.x - f.x, p.y - (f.y + 1)) < 1.5 + p.r) {
              p.vx = -p.vx * 1.25; p.vy = -p.vy * 0.5; p.owner = f.id; p.team = f.team; p.life = Math.max(p.life, 40); p.d *= 1.3; p.hitSet = new Set(); p.back = false;
              this.ev({ e: 'reflect', id: f.id, x: p.x, y: p.y });
            }
          }
        } else f.reflecting = false;
        if (m.hit && T >= m.hit.f[0] && T <= m.hit.f[1]) this.activeBox(f, m.hit, f.move);
        break;
      }
      case 'slam': {
        if (T === 1) { f.slamExtra = 0; if (f.ground) { f.vy = m.hop || 10; f.ground = null; } else f.vy = Math.max(f.vy, 4); }
        if (T > 1 && T < 7) { f.vx *= 0.8; }
        if (T >= 7 && !f.slamLanded) { f.vy = -m.plunge; f.vx *= 0.9; this.activeBox(f, m.hit, f.move); }
        if (f.slamLanded) { f.vx *= 0.7; if (T > f.slamLanded + 16) { this.setState(f, 'idle'); f.mt++; return 'done'; } }
        break;
      }
      case 'charge': {
        if (T === 3 && (f.held & BTN.SPEC) && f.charge < m.hold) { f.charge++; f.mt--; f.vx *= 0.8; if (m.armor) f.armorT = 2; if (!f.ground) f.vy = Math.max(f.vy, -2.5); break; }
        if (T < m.release && m.armor) f.armorT = 2;
        const k = f.charge / m.hold;
        if (T >= m.hit.f[0] && T <= m.hit.f[1]) {
          if (T === m.hit.f[0]) f.vx = f.face * (4 + 10 * k);
          const mult = 1 + (m.maxMult - 1) * k;
          this.activeBox(f, { ...m.hit, d: m.hit.d * mult, b: m.hit.b * (1 + 0.3 * k), g: m.hit.g * (1 + 0.25 * k), r: m.hit.r * (1 + 0.3 * k) }, f.move);
        } else f.vx *= 0.85;
        if (!f.ground) this.airDrift(f, inp, 0.4);
        break;
      }
      case 'trap': {
        f.vx *= 0.8;
        if (T === m.fire) this.spawnTrap(f, m.trap, m.ground);
        if (!f.ground) this.airDrift(f, inp, 0.6);
        break;
      }
      case 'erupt': {
        f.vx *= 0.8;
        if (T === m.fire) {
          const x = f.x + f.face * m.dist;
          const top = this.groundBelow(x, f.y + 3);
          if (top !== null) this.traps.push({ id: this.nextId++, kind: 'hands', owner: f.id, team: f.team, x, y: top, t: 0, delay: m.delay, life: m.delay + 14, hit: m.hit, r: m.hit.r, hitSet: new Set() });
        }
        if (!f.ground) this.airDrift(f, inp, 0.5);
        break;
      }
    }
    return null;
  }

  activeBox(f, h, tag) {
    (this._boxes || (this._boxes = [])).push({ f, h, tag });
  }

  // ---------- dodges ----------
  startDodge(f, kind, dir, inp) {
    f.state = 'dodge'; f.t = 0; f.dodge = kind; f.move = null;
    const stale = Math.min(3, Math.floor(f.dodgeStale / 60));
    f.dodgeLen = kind === 'air' ? 34 : kind === 'roll' ? (f.st.quickDodge ? 24 : 28) : (f.st.quickDodge ? 20 : 24);
    f.dodgeInv = [3, (kind === 'air' ? 18 : 15) - stale * 3];
    f.dodgeDir = dir;
    if (kind === 'roll') f.face = -dir; // roll moves "backwards" visually; face away from travel
    if (kind === 'air') {
      f.airDodge = true;
      let ax = inp ? inp.x : 0, ay = inp ? inp.y : 0;
      const l = Math.hypot(ax, ay);
      if (l > 0.4) { f.vx = (ax / l) * 11; f.vy = (ay / l) * 11; f.dodgeDirectional = true; }
      else { f.vx *= 0.4; f.vy = Math.max(f.vy, 0) * 0.3; f.dodgeDirectional = false; }
      f.lx *= 0.2; f.ly *= 0.2;
    }
    f.dodgeStale += 70;
    this.ev({ e: 'dodge', id: f.id, kind });
  }

  updateDodge(f, inp) {
    const t = f.t;
    if (t >= f.dodgeInv[0] && t <= f.dodgeInv[1]) f.intang = 2;
    if (f.dodge === 'roll') f.vx = t < 18 ? f.dodgeDir * 8.5 : approach(f.vx, 0, 2);
    else if (f.dodge === 'spot') f.vx = approach(f.vx, 0, 2);
    else if (f.dodge === 'air') {
      if (f.dodgeDirectional) { f.vx *= 0.9; f.vy *= 0.9; }
      else this.airDrift(f, inp, 0.4);
    }
    const wasAir = !f.ground;
    this.physics(f, inp, false, f.dodge === 'air' && f.dodgeDirectional && t < 16);
    if (f.dodge === 'air' && f.ground && wasAir) { this.setState(f, 'land'); f.landLag = t < 24 ? 10 : 3; return; }
    if (f.dodge === 'air') this.tryLedge(f);
    if (t >= f.dodgeLen) {
      if (f.dodge === 'roll') f.face = -f.face;
      this.setState(f, f.ground ? 'idle' : 'air');
    }
  }

  shieldBreak(f) {
    this.setState(f, 'stunned'); f.stun = 140; f.shield = SHIELD_MAX * 0.4; f.vy = 12; f.ground = null;
    this.ev({ e: 'break', id: f.id, x: f.x, y: f.y + 1 });
  }

  // ---------- grabs ----------
  updateGrab(f, inp) {
    const v = f.grabbed;
    f.vx *= 0.7;
    f.grabT--;
    if (!v || v.state !== 'grabbed') { this.setState(f, 'idle'); f.grabbed = null; return; }
    if (f.pummel > 0) f.pummel--;
    else if (f.b.atk) { f.b.atk = 0; f.pummel = 16; this.dealDamage(f, v, 1.6, false); this.ev({ e: 'pummel', id: f.id, x: v.x, y: v.y + 1 }); }
    let dir = null;
    if (inp.y > 0.6) dir = 'u'; else if (inp.y < -0.6) dir = 'd';
    else if (Math.abs(inp.x) > 0.6) dir = sign(inp.x) === f.face ? 'f' : 'b';
    if (f.t > 50 && !dir) dir = 'f';
    if (f.grabT <= 0) {
      // escape
      this.setState(f, 'stunned'); f.stun = 14; f.vx = -f.face * 5;
      this.setState(v, 'air'); v.grabber = null; v.vx = -v.face * -6; v.vy = 7; v.ground = null; v.invuln = 10;
      f.grabbed = null; this.ev({ e: 'escape', id: v.id });
      return;
    }
    if (dir && f.t > 6) {
      const th = THROWS[dir];
      const kbScale = 1 + (f.st.weight - 100) / 260;
      f.grabbed = null; v.grabber = null;
      const throwFace = dir === 'b' ? -f.face : f.face;
      if (dir === 'b') { f.face = -f.face; }
      this.setState(v, 'air');
      const ang = dir === 'b' ? 180 - (180 - th.a) : th.a; // already relative
      const fakeHit = { d: th.d, a: dir === 'b' ? 40 : th.a, b: th.b * kbScale, g: th.g * kbScale, fx: dir === 'b' ? 'heavy' : '' };
      const saveFace = f.face; f.face = throwFace;
      this.applyHit(f, v, fakeHit, v.x, v.y + 1, true);
      f.face = saveFace;
      void ang;
      this.setState(f, 'land'); f.landLag = 16; f.move = 'throw_' + dir;
      this.ev({ e: 'throw', id: f.id, dir });
    }
    this.physics(f, inp);
  }

  // ---------- ledges ----------
  tryLedge(f) {
    if (f.ledgeCD > 0 || f.vy > 2 || f.ground || f.grabber) return;
    if (f.ledgeGrabs >= 4) return;
    for (const p of this.plats) {
      if (!p.solid || !p.ledge) continue;
      for (const s of [-1, 1]) {
        const ex = s < 0 ? p.x0 : p.x1;
        const dx = (f.x - ex) * s;
        if (dx < -0.3 || dx > 1.1) continue;
        const hands = f.y + 1.5;
        if (hands < p.y - 0.5 || hands > p.y + 0.9) continue;
        if (this.fighters.some((o) => o !== f && o.state === 'ledge' && o.ledge && o.ledge.p === p && o.ledge.s === s)) continue;
        // grab!
        f.ledge = { p, s };
        this.setState(f, 'ledge');
        f.x = ex + s * 0.45; f.y = p.y - 1.5; f.face = -s; f.vx = f.vy = f.lx = f.ly = 0; f.ff = false;
        f.jumps = f.st.jumps - 1 + (f.feather ? 1 : 0); f.airDodge = false; f.sideUsed = false; f.upUsed = false; f.floatLeft = f.st.float || 0;
        f.invuln = f.ledgeGrabs === 0 ? 36 : 8; f.ledgeGrabs++;
        this.ev({ e: 'ledge', id: f.id, x: ex, y: p.y });
        return;
      }
    }
  }

  updateLedge(f, inp) {
    const { p, s } = f.ledge;
    const ex = s < 0 ? p.x0 : p.x1;
    f.x = ex + s * 0.45; f.y = p.y - 1.5;
    if (f.t < 7) return;
    const toward = -s;
    const release = () => { f.ledge = null; f.ledgeCD = 26; };
    if (f.b.jump || inp.y > 0.6 && f.prevY <= 0.6) {
      f.b.jump = 0; release(); this.setState(f, 'air'); f.vy = f.st.jump * 1.02; f.vx = toward * 2; f.y += 0.4; f.x = ex + s * 0.2;
      this.ev({ e: 'jump', id: f.id, x: f.x, y: f.y }); return;
    }
    const climb = (atk, roll) => {
      release(); this.setState(f, 'climb'); f.climbAtk = atk; f.intang = atk ? 14 : 18;
      f.climbX = ex - s * (roll ? 2.4 : 0.6); f.climbY = p.y; f.climbPlat = p; f.vx = 0; f.vy = 0;
    };
    if (f.b.atk || f.b.heavy) { f.b.atk = f.b.heavy = 0; return climb(true, false); }
    if (f.b.guard) { f.b.guard = 0; return climb(false, true); }
    if (inp.x * toward > 0.6) return climb(false, false);
    if (inp.y < -0.6 || inp.x * toward < -0.6 || f.t > 300) { release(); this.setState(f, 'air'); f.x = ex + s * 0.6; f.vy = 0; return; }
  }

  // ---------- physics ----------
  physics(f, inp, frozen = false, noGrav = false) {
    if (f.state === 'ledge' || f.state === 'grabbed') return;
    const g = f.st.grav * this.grav * (f.feather ? 0.75 : 1);
    if (!f.ground) {
      if (!noGrav) f.vy -= g;
      const maxFall = f.ff ? f.st.ffall : f.st.fall * (f.feather ? 0.75 : 1);
      if (f.ff && f.vy < 0) f.vy = -maxFall;
      if (f.vy < -maxFall) f.vy = approach(f.vy, -maxFall, 1.2);
    } else { f.vy = 0; }
    // launch velocity decays
    f.lx *= 0.925; f.ly *= 0.925;
    if (Math.abs(f.lx) < 0.05) f.lx = 0;
    if (Math.abs(f.ly) < 0.05) f.ly = 0;
    // wind
    let wind = 0;
    if (this.hz.wind > 0 && !frozen) wind = this.hz.windDir * this.stage.wind.force * (f.ground ? 0.6 : 1);
    const ox = f.x, oy = f.y;
    let nx = f.x + (f.vx + f.lx + wind) * DT;
    let ny = f.y + (f.vy + f.ly) * DT;
    if (f.ground) {
      const p = f.ground;
      ny = p.y;
      if (nx < p.x0 - 0.05 || nx > p.x1 + 0.05) {
        // walked off
        f.ground = null;
        if (['idle', 'run', 'crouch', 'land', 'getup', 'tech'].includes(f.state)) this.setState(f, 'air');
        if (f.state === 'shield') this.setState(f, 'air');
        if (f.state === 'attack' && !f.special && /tilt|jab|smash|dash/.test(f.move)) this.setState(f, 'air');
      }
    }
    const vyTot = f.vy + f.ly;
    for (const p of this.plats) {
      if (f.ground === p) continue;
      const inX = nx + HALF_W > p.x0 && nx - HALF_W < p.x1;
      if (p.solid) {
        const bottom = p.y - p.h;
        // landing on top
        if (!f.ground && vyTot <= 0 && oy >= p.y - 0.05 && ny < p.y && nx > p.x0 - 0.15 && nx < p.x1 + 0.15) { this.land(f, p); ny = p.y; continue; }
        // head bump
        if (inX && oy + HEIGHT <= bottom + 0.05 && ny + HEIGHT > bottom) { ny = bottom - HEIGHT; f.vy = Math.min(f.vy, 0); f.ly = -Math.abs(f.ly) * 0.5; continue; }
        // sides
        if (ny < p.y - 0.05 && ny + HEIGHT > bottom && inX) {
          if (ox <= p.x0) { nx = p.x0 - HALF_W; if (f.state === 'hitstun' && Math.abs(f.lx) > 15) { f.lx = -f.lx * 0.5; this.ev({ e: 'wallbounce', id: f.id, x: nx, y: ny + 1 }); } else f.lx = Math.min(f.lx, 0), f.vx = Math.min(f.vx, 0); }
          else if (ox >= p.x1) { nx = p.x1 + HALF_W; if (f.state === 'hitstun' && Math.abs(f.lx) > 15) { f.lx = -f.lx * 0.5; this.ev({ e: 'wallbounce', id: f.id, x: nx, y: ny + 1 }); } else f.lx = Math.max(f.lx, 0), f.vx = Math.max(f.vx, 0); }
          else if (oy >= p.y - 0.6) { ny = p.y; this.land(f, p); }
        }
      } else if (!f.ground && f.dropT === 0 && vyTot <= 0 && oy >= p.y - 0.02 && ny < p.y && nx > p.x0 && nx < p.x1) {
        if (f.state === 'attack' && f.move === 'sp_d' && f.mdef.type === 'slam' && f.inY < -0.6) continue;
        if ((f.state === 'air' || f.state === 'tumble') && f.inY < -0.6 && f.prevY < -0.6 && !f.ff) continue; // holding down drifts through
        this.land(f, p); ny = p.y;
      }
    }
    f.x = nx; f.y = ny;
  }

  land(f, p) {
    const impactVy = f.vy + f.ly;
    f.ground = p; f.vy = 0; f.ff = false;
    if (f.state === 'hitstun' || f.state === 'tumble') {
      if (f.techBuf > 0 || (f.b.guard && f.state === 'hitstun')) {
        f.techBuf = 0; f.ly = 0; f.lx = 0; this.setState(f, 'tech'); f.intang = 20; f.getupDir = Math.abs(f.inX) > 0.5 ? sign(f.inX) : 0;
        this.ev({ e: 'tech', id: f.id, x: f.x, y: f.y }); return;
      }
      if (f.state === 'hitstun' && impactVy < -14) {
        // bounce
        f.ground = null; f.ly = -impactVy * 0.45; f.vy = 0; f.y += 0.02;
        this.ev({ e: 'bounce', id: f.id, x: f.x, y: f.y });
        return;
      }
      if (f.tumble || f.state === 'tumble') { f.lx *= 0.3; f.ly = 0; this.setState(f, 'down'); this.ev({ e: 'knockdown', id: f.id, x: f.x, y: f.y }); return; }
      f.ly = 0; return; // keep hitstun sliding on ground
    }
    f.ly = 0; f.lx *= 0.5;
    if (f.state === 'attack' && f.special && f.mdef.type === 'slam' && !f.slamLanded) {
      f.slamLanded = f.mt || 1;
      const w = f.mdef.wave;
      if (w) for (const d of [-1, 1]) this.projs.push(this.makeProj(f, { kind: 'wave', speed: w.speed, life: w.life, r: 0.55, d: w.d, a: w.a, b: w.b, g: w.g, color: '#ffd8a8', ground: true }, d, f.x + d * 0.6, p.y + 0.35));
      this.ev({ e: 'slam', id: f.id, x: f.x, y: p.y });
      return;
    }
    if (f.state === 'helpless') { this.setState(f, 'land'); f.landLag = 14; }
    else if (f.state === 'air' || f.state === 'tumble') { this.setState(f, 'land'); f.landLag = 3; }
    if (impactVy < -12) this.ev({ e: 'land', id: f.id, x: f.x, y: f.y, hard: true });
  }

  groundBelow(x, fromY) {
    let best = null;
    for (const p of this.plats) if (x >= p.x0 && x <= p.x1 && p.y <= fromY && (best === null || p.y > best)) best = p.y;
    return best;
  }

  updatePlatforms() {
    for (const p of this.plats) {
      if (!p.move) continue;
      const [ox, oy] = platOffset(p, this.frame);
      const nx0 = p.bx0 + ox, ny = p.by + oy;
      p.dx = nx0 - p.x0; p.dy = ny - p.y;
      p.x0 = nx0; p.x1 = p.bx1 + ox; p.y = ny;
      for (const f of this.fighters) if (f.ground === p) { f.x += p.dx; f.y = p.y; }
      for (const it of this.items) if (it.ground === p) { it.x += p.dx; it.y = p.y; }
    }
  }

  // ---------- hits ----------
  hurtbox(f) {
    const crouch = f.state === 'crouch' || (f.mdef && f.mdef.crouch);
    const h = f.state === 'down' ? 0.6 : crouch ? 1.15 : HEIGHT;
    return { x0: f.x - HALF_W - 0.06, x1: f.x + HALF_W + 0.06, y0: f.y, y1: f.y + h };
  }

  canBeHit(f, by) {
    if (f.out || f.state === 'respawn' || f.invuln > 0 || f.intang > 0 || f.vanished) return false;
    if (by && this.cfg.teams && by.team === f.team && by !== f) return false;
    return true;
  }

  resolveHits() {
    const boxes = this._boxes || [];
    this._boxes = [];
    const hits = [];
    for (const { f, h, tag } of boxes) {
      const hx = f.x + f.face * h.x, hy = f.y + h.y;
      for (const v of this.fighters) {
        if (v === f || !this.canBeHit(v, f)) continue;
        if (v.grabbed === f || f.grabbed === v) continue;
        const key = v.id + ':' + tag;
        if (h.rehit) { if (f.rehit[key] && this.frame - f.rehit[key] < h.rehit) continue; }
        else if (f.hitSet.has(key)) continue;
        const hb = this.hurtbox(v);
        if (!circleRect(hx, hy, h.r, hb)) continue;
        hits.push({ f, v, h, hx, hy, key, isGrab: !!h.grab });
      }
      // melee clanks with projectiles: hitting a projectile destroys weak ones
      for (const p of this.projs) {
        if (p.owner === f.id || p.dead || p.team === f.team && this.cfg.teams) continue;
        if (Math.hypot(p.x - hx, p.y - hy) < h.r + p.r && (h.d || 0) >= p.d) { p.dead = true; this.ev({ e: 'clank', x: p.x, y: p.y }); }
      }
    }
    for (const H of hits) {
      const { f, v, h } = H;
      if (H.isGrab) {
        if (!v.ground || v.state === 'hitstun' || f.state !== 'attack') continue;
        f.hitSet.add(H.key);
        this.setState(f, 'grabbing'); f.grabbed = v; f.grabT = 55 + v.percent * 0.45; f.pummel = 0;
        if (v.grabbed) { v.grabbed.grabber = null; this.setState(v.grabbed, 'air'); v.grabbed = null; }
        this.setState(v, 'grabbed'); v.grabber = f; v.item && this.dropItem(v);
        this.ev({ e: 'grab', id: f.id, x: v.x, y: v.y + 1 });
        continue;
      }
      if (h.rehit) f.rehit[H.key] = this.frame; else f.hitSet.add(H.key);
      this.hitFighter(f, v, h, H.hx, H.hy);
    }
  }

  hitFighter(att, v, h, hx, hy, proj = null) {
    // bubble item blocks one hit
    if (v.bubble) { v.bubble = false; v.invuln = 20; this.ev({ e: 'pop', id: v.id, x: v.x, y: v.y + 1 }); if (proj) proj.dead = true; return; }
    // Rowan's shield blocks frontal shots while standing still
    if (proj && v.def.key === 'rowan' && v.ground && (v.state === 'idle' || v.state === 'crouch') && sign(proj.vx) === -v.face) {
      proj.dead = true; this.ev({ e: 'clank', x: proj.x, y: proj.y }); return;
    }
    // counter
    if (v.state === 'attack' && v.special && v.mdef.type === 'counter' && !v.counterHit && v.mt >= v.mdef.window[0] && v.mt <= v.mdef.window[1]) {
      const d = Math.max(v.mdef.minD, (h.d || 5) * v.mdef.mult);
      v.counterHit = { at: v.mt, d, b: Math.max(24, (h.b || 10) * 1.2), g: Math.max(50, (h.g || 20) * 1.1) };
      v.face = sign((proj ? proj.x : att.x) - v.x) || v.face; v.intang = 14;
      if (proj) proj.dead = true;
      if (!proj && att.state === 'attack') { att.hitlag = 10; }
      this.ev({ e: 'counterflash', id: v.id, x: v.x, y: v.y + 1 });
      return;
    }
    // shield
    if (v.state === 'shield') {
      const parry = v.shieldT <= 5;
      if (parry) {
        this.ev({ e: 'parry', id: v.id, x: v.x, y: v.y + 1 });
        v.shieldT = 99; v.shieldStun = 0;
        if (!proj && Math.abs(att.x - v.x) < 3.5) { this.setState(att, 'stunned'); att.stun = 34; att.vx = 0; att.hitlag = 6; }
        if (proj) proj.dead = true;
        v.hitlag = 6;
        return;
      }
      const dmg = (h.d || 4);
      v.shield -= dmg * 1.15;
      v.shieldStun = Math.floor(dmg * 0.55 + 3);
      const dir = sign(v.x - (proj ? proj.x - proj.vx : att.x));
      v.vx = dir * Math.min(10, 2 + dmg * 0.55);
      if (!proj && att.ground) att.vx = -dir * 2.5;
      const lag = Math.floor(3 + dmg * 0.3);
      v.hitlag = lag; if (!proj) att.hitlag = lag;
      if (proj && !proj.pierce) proj.dead = true;
      this.ev({ e: 'shieldhit', id: v.id, x: hx, y: hy, d: dmg });
      if (v.shield <= 0) this.shieldBreak(v);
      return;
    }
    this.applyHit(att, v, h, hx, hy, false, proj);
  }

  // multiplier for damage dealt and knockback taken from catch-up rules
  catchup(f) {
    const lvl = this.cfg.comeback ?? 1;
    if (!lvl || f.id < 0) return { deal: 1, take: 1, tier: 0 };
    const sc = (x) => this.mode === 'stock' ? x.stocks : this.mode === 'zone' ? x.zonePts / 8 : x.score / 2;
    const active = this.fighters.filter((x) => !x.out || this.mode !== 'stock');
    const best = Math.max(...active.map(sc));
    const deficit = Math.max(0, Math.min(3, Math.floor(best - sc(f) + 0.001)));
    const leaderGap = best - Math.max(...active.filter((x) => x !== f).map(sc), -99);
    let take = 1 - deficit * 0.05 * lvl;
    if (sc(f) === best && leaderGap >= 1) take *= 1 + 0.06 * lvl;
    return { deal: 1 + deficit * 0.1 * lvl, take, tier: deficit, leader: sc(f) === best && leaderGap >= 1 };
  }

  dealDamage(att, v, d) {
    v.percent = Math.min(999, v.percent + d);
    v.taken += d; if (att) att.dealt += d;
    if (att) { v.lastHit = att.id; v.lastHitF = this.frame; }
  }

  applyHit(att, v, h, hx, hy, isThrow = false, proj = null) {
    const ca = this.catchup(att), cv = this.catchup(v);
    let dmg = (h.d || 0) * ca.deal;
    if (att.power > 0) dmg *= 1.3;
    if (att.st.comboHeat) { dmg *= 1 + att.heat * 0.06; att.heat = Math.min(6, att.heat + 1); att.heatT = 60; }
    if (att.def.key === 'grimtusk') dmg *= 1 + Math.min(0.25, att.percent / 600);
    let surge = 1;
    if (att.surge > 0) { surge = 1.35; att.surge--; dmg *= 1.2; }
    if (!proj && att.charge > 0 && att.mdef && att.mdef.charge) dmg *= 1 + 0.45 * (att.charge / 60);
    dmg = Math.round(dmg * 10) / 10;
    this.dealDamage(att, v, dmg);
    // knockback
    const p = v.percent;
    const wf = 200 / (v.st.weight + 100);
    let kb = (h.b || 0) + (h.g || 0) * (p / 100) * wf * (1 + dmg / 60);
    kb *= cv.take * surge * (att.power > 0 ? 1.15 : 1);
    if (v.state === 'crouch' && kb < 60) kb *= 0.8;
    // armor: heavy moves ignore weak knockback
    const armored = v.armorT > 0 || (v.st.armorSmash && v.state === 'attack' && /smash/.test(v.move || '') && v.mt < (v.mdef.hits[0].f[0]));
    if (v.armorT > 0) v.armorT--;
    if (armored && kb < 75) {
      this.ev({ e: 'hit', x: hx, y: hy, d: dmg, kb: 0, att: att.id, vic: v.id, armor: true, fx: h.fx });
      v.flash = 8; if (!proj) att.hitlag = 5; v.hitlag = 4;
      return;
    }
    // angle
    let a = h.a ?? 40;
    const dirFace = proj ? sign(proj.vx || att.face) : att.face;
    let ang = dirFace > 0 ? a : 180 - a;
    if (a === 270 || h.spike) {
      ang = a === 270 ? 270 : (dirFace > 0 ? a : 180 - a);
      if (v.ground) { ang = 80; kb *= 0.7; }
    }
    if (h.back) ang = 180 - ang;
    v.pendingKb = { ang, kb, dmg };
    v.item && kb > 30 && this.dropItem(v);
    if (v.grabbed) { const g = v.grabbed; g.grabber = null; this.setState(g, 'air'); v.grabbed = null; }
    if (v.state === 'ledge') { v.ledge = null; v.ledgeCD = 30; }
    const lag = Math.min(22, Math.floor(4 + dmg * 0.42 + (kb > 90 ? 6 : 0)));
    v.hitlag = isThrow ? 1 : lag;
    if (!proj && !isThrow) att.hitlag = lag;
    v.state = 'hitstun'; v.t = 0; v.move = null; v.mdef = null; v.special = false;
    v.hitstun = 1; v.vanished = false; v.reflecting = false;
    v.lastAngle = ang;
    if (isThrow) this.launch(v);
    this.ev({ e: 'hit', x: hx, y: hy, d: dmg, kb, ang, att: att.id, vic: v.id, fx: h.fx || (proj ? proj.kind : ''), proj: !!proj });
  }

  launch(v) {
    const { ang, kb } = v.pendingKb; v.pendingKb = null;
    let a = ang;
    // directional influence: hold perpendicular to the launch to curve it a little
    const ix = v.inX, iy = v.inY;
    if (Math.hypot(ix, iy) > 0.4 && kb > 20) {
      const la = a * deg;
      const cross = Math.cos(la) * iy - Math.sin(la) * ix; // sign of perpendicular hold
      a += clamp(cross, -1, 1) * 14;
    }
    const r = a * deg;
    v.lx = Math.cos(r) * kb; v.ly = Math.sin(r) * kb;
    v.vx = 0; v.vy = 0;
    if (v.ly > 0.5) v.ground = null;
    v.hitstun = Math.floor(kb * 0.4);
    v.tumble = kb >= 40;
    v.techBuf = 0;
    v.state = 'hitstun'; v.t = 0;
    if (v.hitstun <= 0) this.setState(v, v.ground ? 'idle' : 'air');
    if (kb > 60) this.ev({ e: 'launch', id: v.id, kb });
  }

  // ---------- projectiles ----------
  makeProj(f, p, dir, x, y, angDeg = null) {
    let vx, vy;
    if (angDeg !== null) { vx = Math.cos(angDeg * deg) * p.speed; vy = Math.sin(angDeg * deg) * p.speed; }
    else { vx = dir * p.speed; vy = p.vy || 0; }
    return {
      id: this.nextId++, owner: f.id, team: f.team, kind: p.kind, x, y, vx, vy, r: p.r, d: p.d, a: p.a, b: p.b, g: p.g,
      life: p.life, maxLife: p.life, grav: p.grav || 0, homing: p.homing || 0, boomerang: !!p.boomerang, explode: p.explode || 0,
      pierce: !!p.pierce, rehit: p.rehit || 0, finish: p.finish, hitSet: new Set(), rehitT: {}, color: p.color, ground: !!p.ground, charged: p.charged || 0, back: false, t: 0,
    };
  }

  spawnProj(f, p, spreadDeg = 0, onceKey = null, angDeg = null) {
    const x = f.x + f.face * 0.8, y = f.y + (p.kind === 'bomb' ? 1.3 : 1.05);
    const pr = this.makeProj(f, p, f.face, x, y, angDeg);
    if (spreadDeg && angDeg === null) { const s = spreadDeg * deg; const vx = pr.vx, vy = pr.vy; pr.vx = vx * Math.cos(s) - vy * Math.sin(s) * f.face; pr.vy = vy * Math.cos(s) + vx * Math.sin(s) * f.face; }
    pr.onceKey = onceKey;
    this.projs.push(pr);
    this.ev({ e: 'proj', id: f.id, kind: p.kind });
    return pr;
  }

  updateProjs() {
    for (const p of this.projs) {
      if (p.dead) continue;
      p.t++;
      const owner = this.fighters[p.owner];
      if (p.homing) {
        let best = null, bd = 12;
        for (const v of this.fighters) { if (v.id === p.owner || v.out || (this.cfg.teams && v.team === p.team)) continue; const d = Math.hypot(v.x - p.x, v.y + 1 - p.y); if (d < bd) { bd = d; best = v; } }
        if (best) { const ax = best.x - p.x, ay = best.y + 1 - p.y, l = Math.hypot(ax, ay) || 1; const sp = Math.hypot(p.vx, p.vy); p.vx += (ax / l * sp - p.vx) * p.homing; p.vy += (ay / l * sp - p.vy) * p.homing; }
      }
      if (p.boomerang && owner) {
        if (!p.back && p.t > p.maxLife * 0.4) p.back = true;
        if (p.back) {
          const ax = owner.x - p.x, ay = owner.y + 1 - p.y, l = Math.hypot(ax, ay) || 1;
          p.vx += (ax / l * 16 - p.vx) * 0.12; p.vy += (ay / l * 16 - p.vy) * 0.12;
          if (l < 0.8) { p.dead = true; if (owner.hideWeapon) owner.hideWeapon = 0; this.ev({ e: 'catch', id: owner.id }); continue; }
          if (!p.reset) { p.reset = true; p.hitSet.clear(); }
          p.life = Math.max(p.life, 30);
        }
      }
      if (p.grav) p.vy -= p.grav;
      p.x += p.vx * DT; p.y += p.vy * DT;
      p.life--;
      // ground waves follow the ground
      if (p.ground) { const top = this.groundBelow(p.x, p.y + 0.5); if (top === null || p.y - top > 1) p.life = 0; else p.y = top + 0.35; }
      // solid ground
      else if (!p.boomerang) for (const pl of this.plats) if (pl.solid && p.x > pl.x0 && p.x < pl.x1 && p.y < pl.y && p.y > pl.y - pl.h) { p.life = 0; break; }
      if (p.life <= 0) { this.killProj(p); continue; }
      // hits
      for (const v of this.fighters) {
        if (v.id === p.owner || !this.canBeHit(v, owner)) continue;
        const key = v.id;
        if (p.rehit) { if (p.rehitT[key] && p.t - p.rehitT[key] < p.rehit) continue; }
        else if (p.hitSet.has(key)) continue;
        if (!circleRect(p.x, p.y, p.r, this.hurtbox(v))) continue;
        if (p.explode) { this.killProj(p); break; }
        if (p.rehit) p.rehitT[key] = p.t; else p.hitSet.add(key);
        this.hitFighter(owner, v, p, p.x, p.y, p);
        if (!p.pierce && !p.boomerang) { p.dead = true; break; }
      }
    }
    this.projs = this.projs.filter((p) => !p.dead);
  }

  killProj(p) {
    if (p.dead) return;
    p.dead = true;
    if (p.finish) this.explode(this.fighters[p.owner], p.x, p.y, 1.2, { d: p.finish.d, a: 60, b: p.finish.b, g: p.finish.g }, p.color);
    if (p.explode) this.explode(this.fighters[p.owner], p.x, p.y, p.explode, { d: p.d, a: p.a, b: p.b, g: p.g }, p.color);
  }

  explode(owner, x, y, r, h, color) {
    this.ev({ e: 'explode', x, y, r, color });
    for (const v of this.fighters) {
      if (!this.canBeHit(v, owner && owner.id !== v.id ? owner : null) && !(owner && v === owner && v.invuln === 0 && !v.out && v.state !== 'respawn')) continue;
      if (v.out || v.state === 'respawn' || v.intang > 0 || v.invuln > 0) continue;
      const hb = this.hurtbox(v);
      if (!circleRect(x, y, r, hb)) continue;
      const pseudo = { x, vx: sign(v.x - x) || 1, kind: 'explode' };
      const ang = sign(v.x - x) > 0 ? 55 : 55;
      this.hitFighter(owner || this.hazardF, v, { ...h, a: ang, fx: 'explode' }, v.x, v.y + 1, pseudo);
    }
  }

  // ---------- traps ----------
  spawnTrap(f, t, onGround) {
    // one of each trap kind per fighter
    this.traps = this.traps.filter((x) => !(x.owner === f.id && x.kind === t.kind));
    let x = f.x + f.face * 0.9, y = f.y;
    if (onGround) { const top = this.groundBelow(x, f.y + 0.5); if (top === null) { x = f.x; y = this.groundBelow(f.x, f.y + 0.5) ?? f.y; } else y = top; }
    const tr = { id: this.nextId++, kind: t.kind, owner: f.id, team: f.team, x, y: y + (onGround ? 0 : 0.8), vx: onGround ? 0 : f.face * 6, vy: onGround ? 0 : 5, t: 0, life: t.life, r: t.r, def: t, armed: !t.arm, landed: onGround, hitSet: new Set() };
    this.traps.push(tr);
  }

  updateTraps() {
    for (const tr of this.traps) {
      tr.t++;
      const owner = this.fighters[tr.owner];
      if (tr.kind === 'hands') {
        if (tr.t === tr.delay) this.ev({ e: 'hands', x: tr.x, y: tr.y });
        if (tr.t >= tr.delay && tr.t < tr.delay + 10) {
          for (const v of this.fighters) {
            if (tr.hitSet.has(v.id) || (owner && v.id === owner.id) || !this.canBeHit(v, owner)) continue;
            if (!circleRect(tr.x, tr.y + tr.hit.y, tr.r, this.hurtbox(v))) continue;
            tr.hitSet.add(v.id);
            this.hitFighter(owner || this.hazardF, v, { ...tr.hit, a: 85 }, tr.x, tr.y + 1, { x: tr.x, vx: 0.01, kind: 'hands' });
          }
        }
        if (tr.t >= tr.life) tr.dead = true;
        continue;
      }
      if (!tr.landed) {
        tr.vy -= 0.5; tr.x += tr.vx * DT; tr.y += tr.vy * DT;
        const top = this.groundBelow(tr.x, tr.y + 0.6);
        if (top !== null && tr.y <= top) { tr.y = top; tr.landed = true; tr.vx = 0; }
        if (tr.y < this.stage.blast.b) tr.dead = true;
      }
      if (tr.def.arm && tr.t >= tr.def.arm) tr.armed = true;
      if (--tr.life <= 0) { tr.dead = true; continue; }
      if (!tr.armed) continue;
      for (const v of this.fighters) {
        if (v.id === tr.owner || !this.canBeHit(v, owner)) continue;
        const cy = tr.y + 0.4;
        if (!circleRect(tr.x, cy, tr.r, this.hurtbox(v))) continue;
        if (tr.kind === 'snare') {
          tr.dead = true; this.dealDamage(owner, v, tr.def.d);
          this.setState(v, 'stunned'); v.stun = tr.def.stun; v.vx = 0; v.lx = 0;
          this.ev({ e: 'snare', id: v.id, x: tr.x, y: tr.y });
        } else {
          tr.dead = true;
          this.explode(owner, tr.x, cy, tr.r + 0.9, { d: tr.def.d, a: tr.def.a, b: tr.def.b, g: tr.def.g }, tr.def.color);
        }
        break;
      }
    }
    this.traps = this.traps.filter((t) => !t.dead);
  }

  // ---------- items ----------
  updateItems() {
    const freq = this.cfg.items || 'low';
    if (freq !== 'off') {
      if (--this.itemT <= 0) {
        this.itemT = (freq === 'high' ? 380 : 800) + Math.floor(this.rand() * 300);
        if (this.items.length < 4) this.spawnItem();
      }
    }
    for (const it of this.items) {
      if (it.holder !== null) continue;
      it.life--;
      if (!it.ground) {
        it.vy -= 0.35; it.y += it.vy * DT; it.x += (it.vx || 0) * DT;
        for (const p of this.plats) if (it.vy <= 0 && it.x > p.x0 && it.x < p.x1 && it.y <= p.y && it.y > p.y - 1.2) { it.y = p.y; it.ground = p; it.vy = 0; it.vx = 0; }
        if (it.y < this.stage.blast.b) it.life = 0;
      }
      // auto-pickup consumables
      if (it.auto) for (const f of this.fighters) {
        if (f.out || f.state === 'respawn' || f.state === 'grabbed') continue;
        if (Math.abs(f.x - it.x) < 0.8 && it.y > f.y - 0.3 && it.y < f.y + 1.9) { this.consume(f, it); break; }
      }
    }
    this.items = this.items.filter((it) => it.life > 0);
  }

  spawnItem() {
    let tot = 0; for (const k of ITEM_KINDS) tot += k.w;
    let r = this.rand() * tot, pick = ITEM_KINDS[0];
    for (const k of ITEM_KINDS) { r -= k.w; if (r <= 0) { pick = k; break; } }
    const plats = this.plats.filter((p) => p.x1 - p.x0 > 2);
    const p = plats[Math.floor(this.rand() * plats.length)];
    const x = p.x0 + 0.8 + this.rand() * (p.x1 - p.x0 - 1.6);
    const it = { id: this.nextId++, kind: pick.kind, auto: !!pick.auto, x, y: p.y + 9, vy: 0, ground: null, life: 1500, holder: null, ammo: pick.kind === 'blaster' ? 8 : pick.kind === 'mallet' ? 6 : 1 };
    this.items.push(it);
    this.ev({ e: 'itemspawn', id: it.id, x, y: p.y });
  }

  nearItem(f) {
    for (const it of this.items) if (it.holder === null && Math.abs(it.x - f.x) < 1.1 && it.y > f.y - 0.6 && it.y < f.y + 2) return it;
    return null;
  }

  pickItem(f, it) { it.holder = f.id; f.item = it; it.ground = null; this.ev({ e: 'pick', id: f.id, kind: it.kind }); }

  consume(f, it) {
    it.life = 0;
    if (it.kind === 'melon') { f.percent = Math.max(0, f.percent - 30); }
    if (it.kind === 'pepper') f.power = 600;
    if (it.kind === 'feather') { f.feather = 720; f.jumps += 1; }
    if (it.kind === 'bubble') f.bubble = true;
    this.ev({ e: 'consume', id: f.id, kind: it.kind, x: it.x, y: it.y });
  }

  dropItem(f) {
    const it = f.item; if (!it) return;
    it.holder = null; it.x = f.x; it.y = f.y + 1; it.vy = 6; it.vx = -f.face * 2; it.ground = null; f.item = null;
  }

  useItem(f, inp, heavy = false) {
    const it = f.item;
    if (!it) return false;
    if (it.kind === 'bomb') return this.throwItem(f, inp), true;
    if (it.kind === 'blaster') {
      f.state = 'attack'; f.t = 0; f.move = 'item_shoot'; f.mdef = ITEM_MOVES.shoot; f.mt = 0; f.special = false; f.hitSet.clear(); f.rehit = {};
      this.spawnProj(f, { kind: 'laser', speed: 26, life: 34, r: 0.3, d: 4, a: 20, b: 10, g: 12, color: '#ff4d6d' });
      if (--it.ammo <= 0) { f.item = null; it.life = 0; }
      return true;
    }
    if (it.kind === 'mallet') {
      if (Math.abs(inp.x) > 0.3) f.face = sign(inp.x);
      f.state = 'attack'; f.t = 0; f.move = heavy ? 'item_mallet2' : 'item_mallet'; f.mdef = heavy ? ITEM_MOVES.mallet2 : ITEM_MOVES.mallet; f.mt = 0; f.special = false; f.hitSet.clear(); f.rehit = {};
      if (--it.ammo <= 0) { f.item = null; it.life = 0; }
      this.ev({ e: 'swing', id: f.id, heavy: true });
      return true;
    }
    return false;
  }

  throwItem(f, inp) {
    const it = f.item; if (!it) return;
    f.item = null; it.life = 0;
    let ang = 20;
    if (inp.y > 0.5) ang = 80; else if (inp.y < -0.5) ang = f.ground ? 10 : -70; else if (Math.abs(inp.x) > 0.3) { f.face = sign(inp.x); ang = 18; }
    const a = f.face > 0 ? ang : 180 - ang;
    const base = it.kind === 'bomb'
      ? { kind: 'bomb', speed: 16, life: 120, r: 0.38, d: 15, a: 50, b: 30, g: 60, grav: 0.4, explode: 2.0, color: '#ff6b6b' }
      : { kind: 'thrown', speed: 20, life: 60, r: 0.42, d: 8, a: 40, b: 18, g: 34, grav: 0.3, color: '#dee2e6' };
    const pr = this.makeProj(f, base, f.face, f.x + f.face * 0.6, f.y + 1.2, a);
    pr.itemKind = it.kind;
    this.projs.push(pr);
    f.state = 'attack'; f.t = 0; f.move = 'item_throw'; f.mdef = ITEM_MOVES.throw; f.mt = 0; f.special = false; f.hitSet.clear();
    this.ev({ e: 'throwitem', id: f.id });
  }

  // ---------- hazards ----------
  updateHazards() {
    const S = this.stage, hz = this.hz;
    if (S.wind) {
      if (hz.wind > 0) { hz.wind--; }
      else if (--hz.windT <= 0) { hz.windT = S.wind.every + Math.floor(this.rand() * 300); hz.windDir = this.rand() < 0.5 ? -1 : 1; hz.windWarn = S.wind.warn; this.ev({ e: 'windwarn', dir: hz.windDir }); }
      if (hz.windWarn > 0 && --hz.windWarn === 0) { hz.wind = S.wind.dur; this.ev({ e: 'wind', dir: hz.windDir }); }
    }
    if (S.hands) {
      if (--hz.handsT <= 0) {
        hz.handsT = S.hands.every + Math.floor(this.rand() * 240);
        const main = this.plats[0];
        const alive = this.fighters.filter((f) => !f.out && f.ground);
        const n = 2 + Math.floor(this.rand() * 2);
        for (let i = 0; i < n; i++) {
          let x = main.x0 + 1 + this.rand() * (main.x1 - main.x0 - 2);
          if (i === 0 && alive.length) x = clamp(alive[Math.floor(this.rand() * alive.length)].x, main.x0 + 0.5, main.x1 - 0.5);
          const top = this.groundBelow(x, 20);
          if (top === null) continue;
          this.traps.push({ id: this.nextId++, kind: 'hands', owner: -1, team: -1, x, y: top, t: 0, delay: S.hands.warn, life: S.hands.warn + 14, hit: { x: 0, y: 0.8, r: 0.9, d: 10, a: 85, b: 32, g: 40 }, r: 0.9, hitSet: new Set(), hazard: true });
        }
      }
    }
    if (S.geysers) {
      if (--hz.geyT <= 0) {
        hz.geyT = S.geysers.every + Math.floor(this.rand() * 200);
        const xs = S.geysers.xs.filter(() => this.rand() < 0.7);
        if (!xs.length) xs.push(S.geysers.xs[0]);
        for (const x of xs) hz.gey.push({ x, t: 0 });
        this.ev({ e: 'geywarn' });
      }
      for (const g of hz.gey) {
        g.t++;
        if (g.t === S.geysers.warn) this.ev({ e: 'geyser', x: g.x });
        if (g.t > S.geysers.warn && g.t < S.geysers.warn + S.geysers.dur) {
          for (const v of this.fighters) {
            if (!this.canBeHit(v, null) || (g.hit && g.hit.has(v.id))) continue;
            if (Math.abs(v.x - g.x) < 0.95 && v.y < 9 && v.y > -2) {
              (g.hit || (g.hit = new Set())).add(v.id);
              this.hitFighter(this.hazardF, v, { d: 13, a: 90, b: 34, g: 40, fx: 'fire' }, v.x, v.y + 1, { x: g.x, vx: 0.01, kind: 'fire' });
            }
          }
        }
      }
      hz.gey = hz.gey.filter((g) => g.t < S.geysers.warn + S.geysers.dur);
    }
  }

  // ---------- KO, respawn, scoring ----------
  checkBlast(f) {
    const B = this.stage.blast;
    if (f.state === 'respawn') return;
    const top = f.y > B.t && (f.state === 'hitstun' || f.ly > 5 || f.state === 'tumble');
    if (f.x < B.l || f.x > B.r || f.y < B.b || top) this.ko(f);
  }

  ko(f) {
    const B = this.stage.blast;
    this.ev({ e: 'ko', id: f.id, x: clamp(f.x, B.l, B.r), y: clamp(f.y, B.b, B.t), side: f.x < B.l ? 'l' : f.x > B.r ? 'r' : f.y < B.b ? 'b' : 't', color: f.color });
    const killer = f.lastHit !== null && this.frame - f.lastHitF < 480 ? this.fighters[f.lastHit] : null;
    if (killer && killer !== f) { killer.kos++; if (this.mode === 'time') killer.score++; }
    f.falls++;
    if (this.mode === 'time') f.score--;
    if (this.mode === 'zone') f.zonePts = Math.max(0, f.zonePts - 3);
    if (this.mode === 'stock') f.stocks--;
    if (f.grabbed) { f.grabbed.grabber = null; this.setState(f.grabbed, 'air'); f.grabbed = null; }
    if (f.grabber) { f.grabber.grabbed = null; this.setState(f.grabber, 'idle'); f.grabber = null; }
    f.item && this.dropItem(f);
    f.percent = 0; f.lx = f.ly = f.vx = f.vy = 0; f.lastHit = null; f.heat = 0; f.power = 0; f.feather = 0; f.bubble = false;
    f.hitlag = 0; f.pendingKb = null; f.vanished = false; f.ledge = null;
    if (this.mode === 'stock' && f.stocks <= 0) { f.out = true; f.state = 'out'; return; }
    // respawn on a platform above the stage
    f.state = 'respawn'; f.t = 0; f.x = clamp(f.x * 0.2, -4, 4); f.y = 8.5; f.ground = null; f.invuln = 150;
    f.jumps = f.st.jumps - 1; f.airDodge = false; f.sideUsed = false; f.upUsed = false; f.shield = SHIELD_MAX;
    if ((this.cfg.comeback ?? 1) > 0 && this.catchup(f).tier >= 1) { f.surge = 3; this.ev({ e: 'surge', id: f.id }); }
  }

  moveZone() {
    const zs = this.stage.zones;
    let z;
    do { z = zs[Math.floor(this.rand() * zs.length)]; } while (zs.length > 1 && this.zone && z[0] === this.zone.x && z[1] === this.zone.y);
    this.zone = { x: z[0], y: z[1], w: z[2], t: 0, owner: null, contested: false };
    this.zoneT = 720;
    this.ev({ e: 'zonemove', x: z[0], y: z[1] });
  }

  updateMode() {
    if (this.mode === 'zone') {
      const z = this.zone;
      if (--this.zoneT <= 0) this.moveZone();
      const inside = this.fighters.filter((f) => !f.out && f.state !== 'respawn' && Math.abs(f.x - z.x) < z.w / 2 && f.y >= z.y - 0.2 && f.y < z.y + 2.5);
      const teams = new Set(inside.map((f) => f.team));
      z.contested = teams.size > 1; z.owner = teams.size === 1 ? inside[0].team : null;
      if (teams.size === 1) {
        for (const f of inside) f.zonePts += 1 / 60 / inside.length * (this.cfg.teams ? inside.length : 1);
        const tot = this.teamScore(inside[0].team);
        if (tot >= this.zoneTarget) return this.finish();
      } else if (teams.size > 1) {
        // A contested zone still pays a trickle to everyone fighting in it. With 4+ players it is
        // contested almost all the time, and with no trickle matches could run on for 10+ minutes.
        for (const f of inside) f.zonePts += 0.5 / 60;
        for (const t of teams) if (this.teamScore(t) >= this.zoneTarget) return this.finish();
      }
    }
    if (this.mode === 'stock') {
      const aliveTeams = new Set(this.fighters.filter((f) => !f.out).map((f) => f.team));
      if (aliveTeams.size <= 1 && this.fighters.length > 1) return this.finish();
    }
  }

  teamScore(team) {
    let s = 0;
    for (const f of this.fighters) if (f.team === team) s += this.mode === 'zone' ? f.zonePts : this.mode === 'time' ? f.score : f.stocks;
    return s;
  }

  standings() {
    const key = (f) => {
      if (this.mode === 'stock') return f.stocks * 1000 - f.percent + (f.out ? -500 : 0);
      if (this.mode === 'zone') return this.teamScore(f.team) * 100 + f.zonePts;
      return this.teamScore(f.team) * 1000 + f.kos * 10 - f.falls;
    };
    return [...this.fighters].sort((a, b) => key(b) - key(a));
  }

  finish() {
    if (this.over) return;
    this.over = true;
    const order = this.standings();
    this.winner = order[0];
    this.ev({ e: 'gameover', winner: order[0].id, team: order[0].team });
  }

  // ---------- network snapshot ----------
  snapshot() {
    const r = (v) => Math.round(v * 100) / 100;
    return {
      fr: this.frame, cd: this.countdown, tl: this.timeLeft, over: this.over, win: this.winner ? this.winner.id : -1,
      f: this.fighters.map((f) => [r(f.x), r(f.y), f.face, f.state, f.move, f.mt, f.t, r(f.percent), f.stocks, f.score, f.kos, f.falls, f.invuln > 0 || f.intang > 0 ? 1 : 0, f.out ? 1 : 0,
        r(f.shield), f.charge, f.item ? f.item.kind : '', f.power > 0 ? 1 : 0, f.feather > 0 ? 1 : 0, f.bubble ? 1 : 0, f.surge, f.heat, r(f.zonePts), f.vanished ? 1 : 0, f.hideWeapon > 0 ? 1 : 0, f.flash, r(f.vx), r(f.vy + f.ly), f.dodge || '', f.ground ? 1 : 0, f.tumble ? 1 : 0, f.hitlag, r(f.lx), r(f.ly), f.reflecting ? 1 : 0, f.dealt|0]),
      p: this.projs.map((p) => [p.id, p.kind, r(p.x), r(p.y), r(p.vx), r(p.vy), r(p.r), p.color, p.charged ? r(p.charged) : 0]),
      i: this.items.map((it) => [it.id, it.kind, r(it.x), r(it.y), it.holder === null ? -1 : it.holder]),
      t: this.traps.map((t) => [t.id, t.kind, r(t.x), r(t.y), t.t, t.delay || 0, t.armed ? 1 : 0, t.r]),
      pl: this.plats.map((p) => [r(p.x0), r(p.y)]),
      hz: [this.hz.wind, this.hz.windDir, this.hz.windWarn || 0, this.hz.gey.map((g) => [g.x, g.t])],
      z: this.zone ? [this.zone.x, this.zone.y, this.zone.w, this.zone.owner, this.zone.contested ? 1 : 0, this.zoneT] : null,
    };
  }
}

const GRAB = { len: 30, clip: 'PickUp', c1: 0.4, hits: [{ f: [6, 9], x: 0.85, y: 0.95, r: 0.55, d: 0, a: 0, b: 0, g: 0, grab: true }] };
const ITEM_MOVES = {
  shoot: { len: 16, clip: '1H_Ranged_Shoot', hits: [] },
  throw: { len: 20, clip: 'Throw', c0: 0.3, hits: [] },
  mallet: { len: 34, clip: '2H_Melee_Attack_Chop', hits: [{ f: [12, 16], x: 1.2, y: 1.0, r: 0.9, d: 14, a: 40, b: 30, g: 80, fx: 'heavy' }] },
  mallet2: { len: 44, clip: '2H_Melee_Attack_Spin', c1: 0.7, hits: [{ f: [14, 22], x: 0, y: 1.0, r: 1.5, d: 18, a: 45, b: 34, g: 90, fx: 'heavy' }] },
};
export { GRAB, ITEM_MOVES };

function approach(v, t, d) { return v < t ? Math.min(t, v + d) : Math.max(t, v - d); }
function circleRect(cx, cy, r, b) {
  const nx = clamp(cx, b.x0, b.x1), ny = clamp(cy, b.y0, b.y1);
  return (cx - nx) ** 2 + (cy - ny) ** 2 <= r * r;
}
