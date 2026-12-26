// Boxfire's side of "your last 5 games" (shared/matchlog.js does the storing and sending).
// Ten times a second every player's position, aim and state is written as small whole numbers, plus the
// knockouts and what happened to you. Enough to watch the match back through your own eyes, and for
// someone reading the file to see how you really play (where you die, how far you turn, what you use).
import { createMatchLog } from '../../shared/matchlog.js';
import { WEAPONS } from './weapons.js';

export const glog = createMatchLog('boxfire');
export const LOG_HZ = 10;
const WK = Object.keys(WEAPONS);
export const FRAME_COLS = ['id', 'x cm', 'y cm', 'z cm', 'yaw mrad', 'pitch mrad', 'flags: 1 alive, 2 crouch, 4 aiming, 8 fired since last row, 16 sprint, 32 in the air', 'health', 'weapon (index into meta.weapons)'];
const i16 = (v) => Math.max(-32767, Math.min(32767, Math.round(v)));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

let acc = 0, fired = new Set(), C = null, lastYaw = 0, t0 = 0;
export function logBegin(g, { myId, role, seed, settings, touch }) {
  acc = 0; fired = new Set(); t0 = g.time;
  C = { shots: 0, hits: 0, heads: 0, dmgOut: 0, dmgIn: 0, nades: 0, swaps: 0, jumps: 0, alive: 0, aiming: 0, crouched: 0, sprinting: 0, turned: 0, fastTurns: 0, shotsAiming: 0, lives: 0 };
  const me = g.byId(myId); lastYaw = me ? me.yaw : 0;
  glog.begin({
    v: 1, mode: g.s.mode, map: g.map.id, seed, scale: g.s.scale || 1, setup: { bots: g.s.bots, difficulty: g.s.difficulty, style: g.s.style, arena: g.s.arena, goal: g.goal },
    me: myId, role, hz: LOG_HZ, frame: ['time (tenths of a second)', 'player count', 'then per player: ' + FRAME_COLS.join(' | ')], cols: FRAME_COLS.length, weapons: WK,
    roster: g.players.map((p) => ({ id: p.id, name: p.name, bot: p.kind === 'bot' || p.kind === 'remoteBot', level: p.skill || null, team: p.team, gun: p.loadout, backup: p.sidearm })),
    controls: { touch: !!touch, turn: touch ? settings.tsens : settings.sens, boost: touch ? settings.tboost : 0, fov: settings.fov },
  });
}
export function logShot(id) { if (glog.recording) fired.add(id); }
// once a frame; writes a row LOG_HZ times a second
export function logTick(g, me, dt) {
  if (!glog.recording || !C) return;
  if (me && me.alive) {
    C.alive += dt; if (me.ads) C.aiming += dt; if (me.crouch) C.crouched += dt; if (me.sprinting) C.sprinting += dt;
    const d = Math.abs(wrap(me.yaw - lastYaw)); C.turned += d; if (d / Math.max(dt, 0.001) > 4) C.fastTurns += dt; // over ~230 degrees a second
  }
  if (me) lastYaw = me.yaw;
  acc += dt; if (acc < 1 / LOG_HZ) return; acc = 0;
  const row = [i16((g.time - t0) * 10), g.players.length];
  for (const p of g.players) {
    const air = p.body && !p.body.grounded;
    row.push(i16(p.id), i16(p.x * 100), i16(p.y * 100), i16(p.z * 100), i16(wrap(p.yaw) * 1000), i16((p.pitch || 0) * 1000),
      (p.alive ? 1 : 0) | (p.crouch ? 2 : 0) | (p.ads || p.scoping ? 4 : 0) | (fired.has(p.id) ? 8 : 0) | (p.sprinting ? 16 : 0) | (air ? 32 : 0),
      i16(p.hp || 0), Math.max(0, WK.indexOf(p.weapon)));
  }
  fired.clear();
  glog.frame(row);
}
export function logEvent(g, e, myId) {
  if (!glog.recording || !C) return;
  const t = Math.round((g.time - t0) * 10) / 10;
  if (e.e === 'shot') { logShot(e.id); if (e.id === myId) { C.shots++; const m = g.byId(myId); if (m && m.ads) C.shotsAiming++; } return; }
  if (e.e === 'hit') {
    if (e.att === myId && e.vic !== myId) { C.hits++; C.dmgOut += e.dmg; if (e.head) C.heads++; }
    if (e.vic === myId && e.att !== myId) C.dmgIn += e.dmg;
    return;
  }
  if (e.e === 'kill') {
    const a = e.att != null ? g.byId(e.att) : null, v = g.byId(e.vic);
    const dist = a && v ? Math.round(Math.hypot(a.x - v.x, a.z - v.z) * 10) / 10 : null;
    let seen = null; // was the attacker inside what the victim could see? (dying to someone you never saw is worth knowing)
    if (a && v && e.vic === myId) { const to = Math.atan2(-(a.x - v.x), -(a.z - v.z)); seen = Math.abs(wrap(to - v.yaw)) < 0.9; }
    glog.event({ t, k: 'kill', a: e.att, v: e.vic, w: e.w, head: e.head ? 1 : 0, dist, seen, lifeSecs: v && v.spawnT !== undefined ? Math.round((g.time - v.spawnT) * 10) / 10 : null });
    return;
  }
  if (e.e === 'spawn' && e.id === myId) { C.lives++; glog.event({ t, k: 'spawn', x: Math.round(e.x * 10) / 10, z: Math.round(e.z * 10) / 10 }); return; }
  if (e.e === 'nade' && e.owner === myId) { C.nades++; glog.event({ t, k: 'nade' }); return; }
  if (e.e === 'round' || e.e === 'roundEnd') glog.event({ t, k: e.e, n: e.n, why: e.why });
}
export function logSwap() { if (C) C.swaps++; }
export function logJump() { if (C) C.jumps++; }
// result: what the end screen knows. Returns a promise of the saved id (or null when nothing was being recorded).
export function logEnd(g, myId, extra = {}) {
  if (!glog.recording || !C) return Promise.resolve(null);
  const me = g.byId(myId), r1 = (v) => Math.round(v * 10) / 10;
  const out = { secs: Math.round(g.time - t0), ...extra,
    me: me ? { score: me.score, kills: me.kills, deaths: me.deaths, assists: me.assists || 0, dmg: Math.round(me.dmg || 0) } : null,
    board: g.players.map((p) => ({ id: p.id, score: p.score, k: p.kills, d: p.deaths })),
    my: { ...C, dmgOut: Math.round(C.dmgOut), dmgIn: Math.round(C.dmgIn), alive: r1(C.alive), aiming: r1(C.aiming), crouched: r1(C.crouched), sprinting: r1(C.sprinting), turned: r1(C.turned), fastTurns: r1(C.fastTurns) } };
  C = null;
  if (out.secs < 20) { glog.cancel(); return Promise.resolve(null); } // a match left at once is not worth one of the five places
  return glog.end(out);
}
export function logAbort() { C = null; glog.cancel(); }

// ---- reading a saved match back (for the in-game "watch" view and tools/matchlog-read.mjs)
export function decodeFrames(rec) {
  const f = rec.frames, cols = rec.meta.cols || FRAME_COLS.length, out = [];
  for (let i = 0; i + 2 <= f.length;) {
    const t = f[i] / 10, n = f[i + 1]; i += 2;
    const ps = [];
    for (let k = 0; k < n && i + cols <= f.length; k++, i += cols) {
      const fl = f[i + 6];
      // same order as the live replay recorder in main.js, then: fired, hp, sprint
      ps.push([f[i], f[i + 1] / 100, f[i + 2] / 100, f[i + 3] / 100, f[i + 4] / 1000, f[i + 5] / 1000, fl & 1, fl & 2 ? 1 : 0, rec.meta.weapons[f[i + 8]] || 'rifle', fl & 4 ? 1 : 0, fl & 8 ? 1 : 0, f[i + 7], fl & 16 ? 1 : 0]);
    }
    out.push({ t, ps });
  }
  return out;
}
