// Boxfire: the smart plays of the top bots (bots.js SMART / PLAYS). Run: node boxfire/tests/smart-bots.test.mjs
//   - only Sharp and Elite bots make them; Rookie, Chill and Normal play exactly as before
//   - a worked-out grenade lands on its target or is not thrown
//   - three Elite bots deal with a player camping one spot far better with the plays than without
//   - every level still beats the level below, and the plays do not make a bot worse at an even fight
// About 1 minute. The dice are dealt from a fixed seed, so the numbers are the same every run.
import { loadMap, MAP_LIST, CELL } from '../src/maps.js';
import { Game } from '../src/game.js';
import { newBrain, thinkBot, SMART, PLAYS, aimedLob, BOT_LEVELS } from '../src/bots.js';
import { stepNade, nadeDue } from '../src/physics.js';
import { LOADOUTS, SIDEARMS, NADE } from '../src/weapons.js';
{ let seed = 20261226; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const run = (g, secs) => { for (let t = 0; t < secs * 30; t++) g.update(1 / 30); };

// ---- who gets them
ok(SMART.rookie === 0 && SMART.chill === 0 && SMART.normal === 0, 'Rookie, Chill and Normal bots make no smart plays');
ok(SMART.elite === 1 && SMART.sharp > 0 && SMART.sharp < 1, 'Elite bots make all of them, Sharp bots some');
ok(BOT_LEVELS.every((l) => newBrain(l).smart === SMART[l]), 'a bot\'s brain carries its level\'s share');
ok(PLAYS.grudge && PLAYS.nade && PLAYS.lead && PLAYS.preaim && PLAYS.rest && PLAYS.duck, 'the plays that are switched on');

// ---- a worked-out grenade lands where it was meant to, or stays in the hand
{
  let thrown = 0, kept = 0, worst = 0, roof = 0;
  for (const { id } of MAP_LIST) {
    const map = loadMap(id, 3, 1), cells = []; for (let i = 0; i < map.W * map.D; i++) if (map.navOk[i]) cells.push(i);
    for (let k = 0; k < 120; k++) {
      const a = cells[(Math.random() * cells.length) | 0], b = cells[(Math.random() * cells.length) | 0];
      const from = { x: ((a % map.W) + 0.5) * CELL, y: map.h[a] + 1.5, z: (((a / map.W) | 0) + 0.5) * CELL }, to = { x: ((b % map.W) + 0.5) * CELL, y: map.h[b], z: (((b / map.W) | 0) + 0.5) * CELL };
      const d = Math.hypot(to.x - from.x, to.z - from.z); if (d < 8 || d > 30) continue;
      const v = aimedLob(map, from, to); if (!v) { kept++; continue; }
      const n = { x: from.x + (to.x - from.x) / d * 0.4, y: from.y - 0.1, z: from.z + (to.z - from.z) / d * 0.4, vx: v[0], vy: v[1], vz: v[2], t: 0 };
      let due = null; while (!(due = nadeDue(map, n, NADE.fuse, NADE.maxFuse)) || due === 'wait') stepNade(map, n, 1 / 60, NADE.grav);
      thrown++; worst = Math.max(worst, Math.hypot(n.x - to.x, n.z - to.z)); if (due !== 'boom' || !map.navOk[Math.floor(n.z / CELL) * map.W + Math.floor(n.x / CELL)]) roof++;
      ok(Math.hypot(...v) <= NADE.speed * 1.25 + 0.01, 'never thrown harder than an arm can');
    }
  }
  ok(thrown > 150, `plenty of throws are found (${thrown}, ${kept} kept in the hand)`);
  ok(worst < 3.2, `every worked-out grenade bursts on its target (worst ${worst.toFixed(1)} m off)`);
  ok(roof === 0, `none of them ends on a roof (${roof})`);
  console.log(`worked-out grenades: ${thrown} thrown, worst ${worst.toFixed(1)} m from the target, ${kept} not thrown because no arc lands`);
}

// ---- three hunters against a player who camps one spot
const camp = (level, smart, reps = 3) => {
  let ck = 0, cd = 0, nade = 0;
  for (const { id } of MAP_LIST) for (let r = 0; r < reps; r++) {
    let g, camper; g = new Game(loadMap(id, r + 1, 1), { mode: 'squad', bots: 0, difficulty: 'normal', goalScale: 50 }, { authority: true, onEvent: (e) => {
      if (e.e === 'kill' && e.att != null && e.att !== e.vic) { if (e.att === camper.id) ck++; else if (e.vic === camper.id) { cd++; if (e.w === 'nade') nade++; } } } });
    camper = g.addPlayer({ name: 'Camper', kind: 'bot', loadout: 'rifle', sidearm: 'pistol' }); camper.skill = 'elite'; camper.brain = newBrain('elite', 'anchor'); camper.brain.smart = 0; camper.simHuman = true; camper.team = 0;
    camper.dummy = (gg, p, dt) => { const inp = thinkBot(gg, p, dt); inp.wishX = inp.wishZ = 0; inp.jump = false; inp.dash = false; inp.crouch = true; return inp; };
    for (let i = 0; i < 3; i++) { const p = g.addPlayer({ name: 'B' + i, kind: 'bot', loadout: LOADOUTS[i % 5], sidearm: SIDEARMS[i % 4] }); p.skill = level; p.brain = newBrain(level, p.style); if (!smart) p.brain.smart = 0; p.team = 1; }
    run(g, 150);
  }
  return { ck, cd, nade, kd: ck / Math.max(1, cd) };
};
{
  const plain = camp('elite', false), smart = camp('elite', true);
  console.log(`a camper with Elite aim against three Elite bots: without the plays ${plain.ck} knockouts for ${plain.cd} deaths (${plain.kd.toFixed(2)}), ${plain.nade} to grenades; with them ${smart.ck} for ${smart.cd} (${smart.kd.toFixed(2)}), ${smart.nade} to grenades`);
  ok(smart.kd < plain.kd * 0.75, `smart Elite bots handle a camper clearly better (camper K/D ${plain.kd.toFixed(2)} -> ${smart.kd.toFixed(2)})`);
  ok(smart.nade >= plain.nade + 4, `and they flush the camper with grenades (${plain.nade} -> ${smart.nade})`);
  ok(smart.kd > 0.3, `camping still works against them (camper K/D ${smart.kd.toFixed(2)}): harder, not pointless`);
}

// ---- the ladder: each level beats the one below; a smart bot is no worse than the same bot without the plays
const duel = (A, B, mode = 'frenzy', reps = 2) => {
  const K = { [A]: 0, [B]: 0 };
  for (const { id } of MAP_LIST) for (let r = 0; r < reps; r++) {
    let g; g = new Game(loadMap(id, r + 1, 1), { mode, bots: 0, difficulty: 'normal', goalScale: 50 }, { authority: true, onEvent: (e) => { if (e.e === 'kill' && e.att != null && e.att !== e.vic) { const a = g.byId(e.att); if (a) K[a.lv]++; } } });
    for (let i = 0; i < 10; i++) { const lv = i % 2 ? B : A, p = g.addPlayer({ name: 'B' + i, kind: 'bot', loadout: LOADOUTS[(i >> 1) % 5], sidearm: SIDEARMS[(i >> 1) % 4] }); p.lv = lv; p.skill = lv.replace('-plain', ''); p.brain = newBrain(p.skill, p.style); if (lv.endsWith('-plain')) p.brain.smart = 0; }
    if (g.mode.teams) g.balanceTeams();
    run(g, 150);
  }
  return K[A] / (K[A] + K[B]);
};
{
  const es = duel('elite', 'sharp'), sn = duel('sharp', 'normal'), nc = duel('normal', 'chill'), ee = duel('elite', 'elite-plain'), eeS = duel('elite', 'elite-plain', 'squad');
  console.log(`share of knockouts: Elite over Sharp ${(100 * es).toFixed(1)}%, Sharp over Normal ${(100 * sn).toFixed(1)}%, Normal over Chill ${(100 * nc).toFixed(1)}%; smart Elite over plain Elite ${(100 * ee).toFixed(1)}% (free for all), ${(100 * eeS).toFixed(1)}% (teams)`);
  ok(es > 0.53 && sn > 0.53 && nc > 0.53, 'every level still beats the level below');
  ok(ee > 0.47 && eeS > 0.47, 'the smart plays do not cost a bot its even fights');
}

console.log(fails ? `SMART BOTS TEST FAILED: ${fails} of ${checks} checks` : `smart bots test ok: ${checks} checks`);
process.exit(fails ? 1 : 0);
