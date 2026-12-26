// Rule test: guns, backup guns, grenades and the match recorder (Dec 26).
//   - grenades: hold 2, each comes back after NADE.recharge seconds; your own never hurts you; a throw
//     reaches a camper about 30 m away; the landing preview lands where the real grenade lands
//   - backup guns: you carry the one you picked (never a copy of your main gun), bots carry varied ones,
//     Weapon Ladder hands out guns itself
//   - all main guns are roughly equal: bot-vs-bot K/D by gun stays inside a band, at two bot levels
//   - "last 5 games": what was recorded reads back the same, the export file decodes, only 5 are kept
//   node boxfire/tests/gear.test.mjs
import { loadMap, MAP_LIST } from '../src/maps.js';
import { Game, nadePath, throwVel, throwPos } from '../src/game.js';
import { WEAPONS, LOADOUTS, SIDEARMS, sideFor, NADE } from '../src/weapons.js';
import { glog, logBegin, logTick, logEvent, logEnd, decodeFrames, LOG_HZ } from '../src/gamelog.js';
import { unb64, KEEP } from '../../shared/matchlog.js';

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
      g.throwNade(a); run(g, NADE.maxFuse + 0.5); g.onEvent = seen;
      if (!end) { ok(false, `${id}: a thrown grenade bursts`); continue; }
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
