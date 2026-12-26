// Rule test: guns, backup guns, grenades and the match recorder (Dec 26).
//   - grenades: hold 2, each comes back after NADE.recharge seconds; your own never hurts you; a throw
//     reaches a camper about 30 m away; the landing preview lands where the real grenade lands
//   - backup guns: you carry the one you picked (never a copy of your main gun), bots carry varied ones,
//     Weapon Ladder hands out guns itself
//   - all main guns are roughly equal: bot-vs-bot K/D by gun stays inside a band, at two bot levels
//   - "last 5 games": what was recorded reads back the same, the export file decodes, only 5 are kept
//   node boxfire/tests/gear.test.mjs
import { readFileSync } from 'node:fs';
import { loadMap, MAP_LIST, CELL } from '../src/maps.js';
import { Game, nadePath, throwVel, throwPos } from '../src/game.js';
import { WEAPONS, LOADOUTS, SIDEARMS, sideFor, NADE } from '../src/weapons.js';
import { glog, logBegin, logTick, logEvent, logEnd, decodeFrames, LOG_HZ } from '../src/gamelog.js';
import { unb64, KEEP } from '../../shared/matchlog.js';

// Bot matches roll dice. With real dice this file failed about 1 run in 3 with no code change (a 30 s match
// with no knockout to list, a gun's K/D just outside its band) and turned other games' pull requests red.
// So the dice are dealt from a fixed seed: the same answer every run, and it still moves when the game does.
{ let seed = 20261226; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const mk = (mode = 'frenzy', map = 'sunbaked', onEvent = () => {}) => new Game(loadMap(map, 5, 1), { mode, bots: 0, difficulty: 'normal', goalScale: 50 }, { authority: true, onEvent });
const run = (g, secs, each) => { for (let t = 0; t < secs * 30 && !g.over; t++) { g.update(1 / 30); each && each(); } };
const still = () => ({ wishX: 0, wishZ: 0 });

// ---- grenades
{
  const g = mk(); const a = g.addPlayer({ name: 'A', kind: 'bot' }), b = g.addPlayer({ name: 'B', kind: 'bot' });
  a.dummy = still; b.dummy = still; run(g, 4);
  ok(a.alive && a.nades === NADE.count && NADE.count === 2, `you start with ${NADE.count} grenades`);
  ok(g.throwNade(a) && g.throwNade(a) && a.nades === 0, 'two can be thrown back to back');
  ok(g.throwNade(a) === null, 'a third in a row cannot');
  run(g, NADE.recharge - 0.5); ok(a.nades === 0, `none back before ${NADE.recharge} s`);
  run(g, 1); ok(a.nades === 1, `one back after ${NADE.recharge} s`);
  run(g, NADE.recharge + 0.5); ok(a.nades === 2, `the second after another ${NADE.recharge} s`);
  run(g, 20); ok(a.nades === 2, 'never more than 2');
  // your own grenade at your feet: no damage to you, a knockout for an enemy standing there
  a.hp = 100; a.spawnShield = 0; b.spawnShield = 0; b.x = b.body.x = a.x + 0.8; b.z = b.body.z = a.z; b.y = b.body.y = a.y; b.hp = 100;
  g.explode({ id: 99, owner: a.id, x: a.x, y: a.y + 0.1, z: a.z });
  ok(a.hp === 100 && a.alive, `your own grenade never hurts you (health ${a.hp})`);
  ok(!b.alive, 'the same blast knocks out an enemy beside you');
}
{ // reach and preview, on every map
  let far = 0, worst = 0, n = 0, bounced = 0;
  for (const { id } of MAP_LIST) {
    const g = mk('frenzy', id); const a = g.addPlayer({ name: 'A', kind: 'bot' }); a.dummy = still; run(g, 4);
    for (let k = 0; k < 24; k++) {
      a.yaw = k * 0.27; a.pitch = [0.0, 0.25, 0.5, 0.75][k % 4]; a.nades = 2;
      const pos = throwPos(a, g.map), vel = throwVel(a.yaw, a.pitch, 0, 0);
      const pre = nadePath(g.map, pos, vel);
      let end = null; const seen = g.onEvent; g.onEvent = (e) => { if (e.e === 'boom') end = e; };
      g.throwNade(a); run(g, NADE.maxFuse + 4.5); g.onEvent = seen;
      if (!end) { ok(pre.dud, `${id}: a thrown grenade bursts (unless the preview also said dud)`); continue; }
      const d = Math.hypot(end.x - pre.end[0], end.y - pre.end[1], end.z - pre.end[2]);
      if (d > 0.6 && process.env.DEBUG) console.log(id, k, d.toFixed(1), pos.map((v) => v.toFixed(1)), pre.end.map((v) => v.toFixed(1)), [end.x, end.y, end.z], pre.t.toFixed(2));
      worst = Math.max(worst, d); n++; if (pre.pts.length > 12 && pre.hit) bounced++;
      far = Math.max(far, Math.hypot(end.x - a.x, end.z - a.z));
    }
  }
  ok(worst < 0.6, `the landing preview is where the grenade really bursts (worst miss ${worst.toFixed(2)} m over ${n} throws on ${MAP_LIST.length} maps)`);
  ok(far >= 26, `a grenade reaches a camper far away (longest ${far.toFixed(1)} m)`);
  console.log(`grenades: preview vs real burst worst ${worst.toFixed(2)} m over ${n} throws (${bounced} touched something first); longest throw ${far.toFixed(1)} m`);
}

{ // never on a roof or outside the arena: thrown from anywhere people can stand, at any angle, every map and size
  let s = 7; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  let tot = 0, out = 0, dud = 0, longest = 0;
  for (const { id } of MAP_LIST) for (const scale of [1, 0.7, 0.5]) for (const seed of id === 'remix' ? [1, 2, 3, 4] : [1]) {
    const map = loadMap(id, seed, scale); const cells = []; for (let i = 0; i < map.W * map.D; i++) if (map.navOk[i]) cells.push(i);
    for (let k = 0; k < 600; k++) {
      const i = cells[(rnd() * cells.length) | 0], x = ((i % map.W) + 0.2 + rnd() * 0.6) * CELL, z = (((i / map.W) | 0) + 0.2 + rnd() * 0.6) * CELL;
      const np = nadePath(map, [x, map.h[i] + 1.5, z], throwVel(rnd() * 6.283, -0.3 + rnd() * 1.3, 0, 0));
      tot++; longest = Math.max(longest, np.t);
      if (np.dud) { dud++; continue; }
      if (!map.navOk[Math.floor(np.end[2] / CELL) * map.W + Math.floor(np.end[0] / CELL)]) out++;
    }
  }
  ok(out === 0, `no grenade bursts on a roof, a wall top or outside the arena (${out} of ${tot} throws)`);
  ok(dud <= tot * 0.01, `hardly any grenade is lost for good on a sealed roof (${dud} of ${tot})`);
  ok(longest <= NADE.maxFuse + 3.1, `none hangs about for long (longest ${longest.toFixed(1)} s)`);
  console.log(`grenades out of play: ${tot} throws, ${out} burst on a roof or outside, ${dud} duds, longest ${longest.toFixed(1)} s before bursting`);
}
{ // red means an enemy: no arena colour (surfaces, signs, minimap) is red or near it
  const hsv = (hex) => { const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, mx ? d / mx : 0, mx]; };
  const src = readFileSync(new URL('../src/maps.js', import.meta.url), 'utf8').split('export const MAP_LIST')[0] + readFileSync(new URL('../src/world.js', import.meta.url), 'utf8');
  const reds = [...new Set(src.match(/#[0-9a-fA-F]{6}\b/g) || [])].filter((c) => { const [h, sa, v] = hsv(c); return (h < 18 || h > 335) && sa > 0.42 && v > 0.35; });
  ok(reds.length === 0, `no red in the arena colours (found ${reds.join(', ') || 'none'})`);
}

// ---- backup guns
{
  ok(SIDEARMS.length >= 4 && SIDEARMS.every((k) => WEAPONS[k]), 'four backup guns to pick from');
  ok(sideFor('rifle', 'stub') === 'stub' && sideFor('cannon', 'cannon') === 'pistol' && sideFor('rifle', 'rail') === 'pistol' && sideFor('rifle') === 'pistol', 'you carry the backup you picked; never your main gun twice, never a main gun as backup');
  const g = mk(); const a = g.addPlayer({ name: 'A', kind: 'bot', loadout: 'rail', sidearm: 'burst' }); a.dummy = still; run(g, 4);
  ok(a.slots.join() === 'rail,burst', `spawned with the picked backup (${a.slots})`);
  ok(g.swapWeapon(a, 1) && a.weapon === 'burst' && a.ammo === WEAPONS.burst.mag, 'swap brings it out with a full magazine');
  const g2 = mk(); g2.fillBots(10); run(g2, 4);
  ok(new Set(g2.players.map((p) => p.slots[1])).size >= 3, `bots carry varied backups (${[...new Set(g2.players.map((p) => p.slots[1]))]})`);
  const g3 = mk('ladder'); g3.fillBots(4); run(g3, 4);
  ok(g3.players.every((p) => p.slots.length === 1), 'Weapon Ladder: no backup, the ladder picks your gun');
  for (const k of SIDEARMS) if (k !== 'cannon') { const w = WEAPONS[k], best = Math.max(...LOADOUTS.map((m) => WEAPONS[m].dmg * WEAPONS[m].pellets * WEAPONS[m].mag)); ok(w.dmg * w.pellets * w.mag < best * 0.6, `${w.short} is a backup, not a second main gun (damage per magazine ${w.dmg * w.pellets * w.mag})`); }
}

{ // bots get random guns every match, and in team modes both teams get the same set
  const deal = (mode) => { const g = mk(mode, 'sunbaked'); g.addPlayer({ id: 1, name: 'You', kind: 'local', loadout: 'rifle' }); g.fillBots(8); return g.players.filter((p) => p.kind === 'bot'); };
  const byName = new Map(), firstGuns = new Set(); let unfair = 0, allFive = 0;
  for (let r = 0; r < 40; r++) {
    const bots = deal('frenzy'); firstGuns.add(bots[0].loadout);
    for (const b of bots) { if (!byName.has(b.name)) byName.set(b.name, new Set()); byName.get(b.name).add(b.loadout); }
    if (new Set(bots.slice(0, 5).map((b) => b.loadout)).size === 5) allFive++;
    const sq = deal('squad'), set = (t) => sq.filter((b) => b.team === t).map((b) => b.loadout + '+' + b.sidearm).sort();
    const a = set(0), b = set(1), [small, big] = a.length <= b.length ? [a, b] : [b, a], rest = [...big];
    for (const x of small) { const i = rest.indexOf(x); if (i < 0) unfair++; else rest.splice(i, 1); }
  }
  ok(firstGuns.size >= 4, `the first bot's gun changes from match to match (${firstGuns.size} different guns in 40 matches)`);
  ok([...byName.values()].every((v) => v.size >= 3), 'no bot name is tied to one gun');
  ok(allFive === 40, 'every match still shows all five guns before any repeats');
  ok(unfair === 0, `team modes: every bot gun on one team is matched on the other (${unfair} unmatched in 40 matches)`);
}

// ---- all main guns roughly equal: 10 bots, two per gun, every map
for (const [diff, lo, hi] of [['normal', 0.82, 1.2], ['sharp', 0.82, 1.2]]) {
  const K = {}, D = {};
  for (const { id } of MAP_LIST) for (const seed of [1, 2, 3, 4, 5, 6]) {
    let g; g = new Game(loadMap(id, seed, 1), { mode: 'frenzy', bots: 0, difficulty: diff, goalScale: 50 }, { authority: true, onEvent: (e) => {
      if (e.e === 'kill' && e.att != null && e.att !== e.vic) { const a = g.byId(e.att).loadout, v = g.byId(e.vic).loadout; K[a] = (K[a] || 0) + 1; D[v] = (D[v] || 0) + 1; }
    } });
    for (let i = 0; i < 10; i++) g.addPlayer({ name: 'B' + i, kind: 'bot', loadout: LOADOUTS[(i + seed) % LOADOUTS.length], sidearm: SIDEARMS[(i + seed) % SIDEARMS.length] });
    run(g, 150);
  }
  const kd = LOADOUTS.map((w) => [w, K[w] / (D[w] || 1)]);
  for (const [w, r] of kd) ok(r >= lo && r <= hi, `${diff} bots: ${WEAPONS[w].short} K/D ${r.toFixed(2)} is inside ${lo} to ${hi}`);
  console.log(`gun balance, ${diff} bots, K/D by main gun: ${kd.map(([w, r]) => `${WEAPONS[w].short} ${r.toFixed(2)}`).join(', ')}`);
}

// ---- last 5 games
{
  let id = null, truth = [];
  for (let m = 0; m < KEEP + 2; m++) {
    let g; g = mk('frenzy', 'sunbaked', (e) => logEvent(g, e, 1));
    g.addPlayer({ id: 1, name: 'You', kind: 'bot', loadout: 'rifle', sidearm: 'stub' }); g.fillBots(4);
    logBegin(g, { myId: 1, role: 'solo', seed: 5, settings: { sens: 1, tsens: 1.25, tboost: 1, fov: 85 }, touch: true });
    truth = [];
    run(g, 30, () => { const before = glog.recording; logTick(g, g.byId(1), 1 / 30); void before; if (Math.round(g.time * 30) % 3 === 0) truth.push([g.time, g.byId(1).x, g.byId(1).z]); });
    id = await logEnd(g, 1, { won: false });
  }
  const list = await glog.list();
  ok(list.length === KEEP, `only the last ${KEEP} matches are kept (${list.length})`);
  ok(list[0].id === id, 'newest first');
  const rec = await glog.get(id), fr = decodeFrames(rec);
  ok(Math.abs(fr.length - 30 * LOG_HZ) <= 3, `${LOG_HZ} rows a second (${fr.length} rows in 30 s)`);
  const N = rec.meta.roster.length; ok(N >= 4 && fr.every((f) => f.ps.length === N), `every row has every player (${N})`);
  // a recorded position is the real one to the centimetre
  let worst = 0; for (const f of fr) { const me = f.ps.find((q) => q[0] === 1), tr = truth.reduce((b, c) => (Math.abs(c[0] - 0 - f.t) < Math.abs(b[0] - f.t) ? c : b)); if (Math.abs(tr[0] - f.t) < 0.06) worst = Math.max(worst, Math.hypot(me[1] - tr[1], me[3] - tr[2]) - 0.35); }
  ok(worst < 0.05, `recorded positions match the match (worst ${Math.max(0, worst).toFixed(2)} m beyond one step)`);
  ok(rec.result.secs >= 29 && rec.result.my && rec.result.me && rec.meta.roster.find((r) => r.id === 1).backup === 'stub', 'the summary carries the result, your numbers and who played with what');
  ok(rec.events.some((e) => e.k === 'kill' && e.dist != null), 'knockouts are listed with who, what gun and how far');
  const file = await glog.file(), j = JSON.parse(await file.text());
  ok(j.app === 'game-night-matchlog' && j.matches.length === KEEP, 'the "Send" file holds all kept matches');
  const back = unb64(j.matches[0].frames); ok(back.length === rec.frames.length && back.every((v, i) => v === rec.frames[i]), 'the file decodes back to the same rows');
  ok(!/email|token|password/i.test(JSON.stringify(j)), 'nothing but play data in the file');
  console.log(`last 5 games: ${fr.length} rows for 30 s with ${N} players, file for ${KEEP} matches ${(file.size / 1024).toFixed(0)} KB`);
}

console.log(fails ? `gear test: ${fails} of ${checks} FAILED` : `gear test ok: ${checks} checks`);
process.exit(fails ? 1 : 0);
