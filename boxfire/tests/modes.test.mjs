// Rule test: the mode rules the owner decided on Dec 22 (shipped Dec 26). Each check uses their own numbers.
//   Frenzy: points for damage, knockouts and assists, points lost when you go down, never below 0.
//           10 knockouts and 0 deaths must beat 21 knockouts and 20 deaths. Revenge is a small bonus.
//   Showdown: half of each hit heals back by itself (100, take 60 = 40, heals to 70, take 40 = 30, heals to 50).
//           Every knockout heals you to full. Armour is a flat +40 that takes damage first (100+40, take 100 = 40).
//   Bounty: only in modes where it pays something you can see (not Weapon Ladder, not Hill Hold).
//   Hill Hold: the next zone is announced 10 s early, and every zone is on floor you can stand on.
//   Camping: 2 knockouts from one spot inside 20 s puts you on every map for 6 s (not in Hill Hold).
//   Duo Showdown: down with your partner up = back after 8 s, then 12, 16...; both down = out.
//   node boxfire/tests/modes.test.mjs
import { loadMap, MAP_LIST, CELL, arenaScale } from '../src/maps.js';
import { Game, MODES, POINTS, ARMOUR, CAMP, HILL, DUO, BOUNTY_MODES, bountyReward, inHill } from '../src/game.js';
// Fixed dice (Dec 26): bot matches roll Math.random, and a check that passes 9 runs in 10 turns other games'
// pull requests red by chance. Same deal every run; the numbers still move when the game changes.
{ let seed = 20261226; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }


let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

// a match of people who stand still (no bots), so every number below is caused by the test alone
function mk(mode, n, extra = {}, onEvent = () => {}) {
  const map = loadMap(extra.map || 'sunbaked', 5, 1);
  const g = new Game(map, { mode, bots: 0, ...extra }, { authority: true, onEvent });
  const ps = []; for (let i = 0; i < n; i++) ps.push(g.addPlayer({ name: 'P' + i, kind: 'human', team: extra.teams ? extra.teams[i] : undefined }));
  if (g.mode.duo) ps.forEach((p, i) => { p.team = i >> 1; });
  g.countdown = 0;
  if (g.mode.br) { g.update(1 / 30); g.countdown = 0; } else for (const p of ps) g.respawn(p);
  for (const p of ps) p.spawnShield = 0;
  return { g, ps };
}
const run = (g, secs) => { for (let t = 0; t < secs * 30; t++) { if (g.mode.br) g.sdT = 0; /* keep the storm out of the sums */ g.update(1 / 30); for (const p of g.players) p.spawnShield = 0; } };
const hit = (g, a, v, d) => { v.spawnShield = 0; a.tier = 0; a.overdriveT = 0; g.damage(a, v, d, false); };
const ko = (g, a, v) => { for (let k = 0; k < 6 && v.alive; k++) hit(g, a, v, 100); };
const back = (g, p) => { if (!p.alive) g.respawn(p); p.spawnShield = 0; };

// ------------------------------------------------------------ Frenzy points
{
  ok(POINTS.death < 0 && -POINTS.death >= POINTS.kill + 40, 'going down costs more than a clean knockout earns on top of its damage');
  const { g, ps } = mk('frenzy', 4, { goalScale: 100 });
  const [A, B, C, D] = ps;
  // A: 10 knockouts, never goes down
  for (let k = 0; k < 10; k++) { back(g, C); ko(g, A, C); }
  // B: 21 knockouts, 20 deaths
  for (let k = 0; k < 21; k++) { back(g, D); back(g, B); ko(g, B, D); if (k < 20) { back(g, D); ko(g, D, B); } }
  ok(A.kills === 10 && A.deaths === 0 && B.kills === 21 && B.deaths === 20, `set-up: A ${A.kills}/${A.deaths}, B ${B.kills}/${B.deaths}`);
  ok(A.score > B.score, `10 knockouts and 0 deaths (${A.score} pts) beats 21 and 20 (${B.score} pts)`);
  ok(ps.every((p) => p.score >= 0 && p.pts >= 0), 'points never go below 0');
  // exact values, fresh match
  const m2 = mk('frenzy', 3, { goalScale: 100, bounty: false }); const [X, Y, Z] = m2.ps;
  hit(m2.g, X, Y, 30);
  ok(X.score === 30 * POINTS.dmg, `30 damage = ${30 * POINTS.dmg} points (got ${X.score})`);
  hit(m2.g, Z, Y, 30); // Z will get the assist
  ko(m2.g, X, Y);
  ok(X.score === 30 + 40 + POINTS.kill, `finishing a 100 hp player after 30 + 40 of your own damage = 70 + ${POINTS.kill} (got ${X.score})`);
  ok(Z.score === 30 + POINTS.assist && Z.assists === 1, `an assist is worth ${POINTS.assist} on top of its damage (got ${Z.score})`);
  ok(Y.score === 0, 'the player knocked out with 0 points stays at 0');
  // revenge
  back(m2.g, Y); const before = Y.score; let rev = false;
  m2.g.onEvent = (e) => { if (e.e === 'kill' && e.rev) rev = true; };
  ko(m2.g, Y, X);
  ok(Y.score - before === 100 + POINTS.kill + POINTS.revenge, `knocking out whoever last knocked you out pays ${POINTS.revenge} extra (got ${Y.score - before})`);
  ok(rev, 'that knockout is marked REVENGE for the screen');
  ok(POINTS.revenge > 0 && POINTS.revenge <= POINTS.kill / 2, 'revenge is a small bonus, not a second knockout');
  back(m2.g, X); const b2 = Y.score; ko(m2.g, Y, X);
  ok(Y.score - b2 === 100 + POINTS.kill, 'revenge pays once: the next knockout of the same player is a normal one');
  ok(MODES.frenzy.goal >= 1500, 'the Frenzy target is points, not 25 knockouts');
}

// ------------------------------------------------------------ Showdown healing, full heal, armour
for (const mode of ['showdown', 'duos']) {
  const { g, ps } = mk(mode, 4); const [A, B, C, D] = ps;
  ok(ps.every((p) => p.alive), `${mode}: everyone starts the round alive`);
  const foe = mode === 'duos' ? C : B; // in duos A and B are partners
  hit(g, foe, A, 60);
  ok(A.hp === 40, `${mode}: 100, take 60 = 40 (got ${A.hp})`);
  run(g, 9);
  ok(near(A.hp, 70), `${mode}: ...heals back half of it, to 70 (got ${A.hp.toFixed(1)})`);
  hit(g, foe, A, 40);
  ok(near(A.hp, 30), `${mode}: take 40 = 30 (got ${A.hp.toFixed(1)})`);
  run(g, 9);
  ok(near(A.hp, 50), `${mode}: ...heals to 50 and stops there (got ${A.hp.toFixed(1)})`);
  run(g, 6);
  ok(near(A.hp, 50), `${mode}: the lost half never comes back by waiting (got ${A.hp.toFixed(1)})`);
  // a knockout heals to full
  let full = false; g.onEvent = (e) => { if (e.e === 'kill') full = true; };
  ko(g, A, foe);
  ok(A.hp === 100 && full, `${mode}: a knockout heals you to full (got ${A.hp})`);
  // armour: flat 40, takes damage first, does not count toward the half-heal
  A.shield = ARMOUR; A.hp = 100; A.owed = 0;
  ok(ARMOUR === 40, 'armour is a flat 40');
  hit(g, D, A, 100);
  ok(A.hp === 40 && A.shield === 0, `${mode}: 100 + 40 armour, take 100 = 40 health and no armour (got ${A.hp} + ${A.shield})`);
  run(g, 9);
  ok(near(A.hp, 70), `${mode}: only the 60 that got through the armour counts for healing: back to 70 (got ${A.hp.toFixed(1)})`);
}
{ // regen elsewhere is unchanged: all of it comes back
  const { g, ps } = mk('frenzy', 2, { goalScale: 100 }); hit(g, ps[1], ps[0], 60); run(g, 9);
  ok(ps[0].hp === 100, `Frenzy: health still comes back in full (got ${ps[0].hp})`);
}

// ------------------------------------------------------------ bounty only where it pays
{
  ok(!BOUNTY_MODES.ladder && !BOUNTY_MODES.hill, 'no bounty in Weapon Ladder or Hill Hold (it paid nothing there)');
  ok(BOUNTY_MODES.frenzy && BOUNTY_MODES.squad && BOUNTY_MODES.showdown && BOUNTY_MODES.duos, 'bounty stays in Frenzy, Squad Clash and both Showdowns');
  for (const m of Object.keys(BOUNTY_MODES)) ok(/^\+\d+/.test(bountyReward(m, 3)), `${m}: the bounty says what it pays ("${bountyReward(m, 3)}")`);
  // Squad: a starred player is worth one extra for the team
  const { g, ps } = mk('squad', 4, { teams: [0, 0, 1, 1], goalScale: 10 }); const [A, , C, D] = ps;
  for (let k = 0; k < 4; k++) { back(g, A); ko(g, C, A); } // C is now on a streak: starred
  const t0 = g.teamScore[0]; back(g, A); A.streak = 0; ko(g, A, C);
  ok(g.teamScore[0] - t0 === 2, `Squad Clash: knocking out a starred player scores 2 (got ${g.teamScore[0] - t0})`);
  const t1 = g.teamScore[0]; ko(g, A, D);
  ok(g.teamScore[0] - t1 === 1, 'Squad Clash: an ordinary knockout scores 1');
  // every mode tells its rules in a few short lines for the start card
  for (const [id, m] of Object.entries(MODES)) ok(Array.isArray(m.rules) && m.rules.length >= 1 && m.rules.length <= 4 && m.rules.every((r) => r.split(/\s+/).length <= 14), `${id}: start-card rules are a few short lines`);
}

// ------------------------------------------------------------ Hill Hold
{
  for (const { id } of MAP_LIST) for (const n of [2, 4, 6, 10]) {
    const m = loadMap(id, 11, arenaScale(n, 'hill', id));
    const bad = m.hills.filter((h) => { const i = Math.floor(h.z / CELL) * m.W + Math.floor(h.x / CELL); return !m.mainOk[i] || Math.abs(m.h[i] - h.y) > 0.01; });
    ok(m.hills.length >= 1 && bad.length === 0, `${id} for ${n}: every zone is on floor you can walk onto (${bad.length} are not)`);
  }
  let soonAt = null, movedAt = null, soonIdx = null;
  const { g, ps } = mk('hill', 2, { goalScale: 100 }, (e) => { if (e.e === 'hillSoon' && soonAt === null) { soonAt = g.time; soonIdx = e.i; } });
  const first = g.hillIdx;
  // standing in the zone alone scores; two rivals in it do not
  const h = g.map.hills[g.hillIdx]; const put = (p, dx) => { p.body.x = p.x = h.x + dx; p.body.z = p.z = h.z; p.body.y = p.y = h.y; };
  put(ps[0], 0); ps[1].body.x = ps[1].x = h.x + 40;
  ok(inHill(h, ps[0]), 'standing on the zone counts as in it');
  const s0 = ps[0].score; run(g, 3);
  ok(ps[0].score > s0, `alone in the zone you score (${s0} -> ${ps[0].score})`);
  put(ps[0], 0); put(ps[1], 1); const s1 = ps[0].score + ps[1].score; run(g, 3);
  ok(ps[0].score + ps[1].score === s1, 'two rivals in the zone: nobody scores');
  for (let t = 0; t < HILL.move * 30 && movedAt === null; t++) { g.update(1 / 30); if (g.hillIdx !== first) movedAt = g.time; }
  ok(g.hillIdx === soonIdx, 'it moves to the place that was announced');
  ok(soonAt !== null && movedAt !== null && near(movedAt - soonAt, HILL.warn, 0.2), `the next zone is announced ${HILL.warn} s before the move (${soonAt?.toFixed(1)} -> ${movedAt?.toFixed(1)})`);
  ok(soonIdx !== first, 'the zone really moves');
}

// ------------------------------------------------------------ camping reveal
{
  let camp = 0; const { g, ps } = mk('frenzy', 3, { goalScale: 100 }, (e) => { if (e.e === 'camp') camp++; }); const [A, B] = ps;
  ko(g, A, B); ok(camp === 0 && !(A.pingT > 0), 'one knockout from a spot shows nothing');
  back(g, B); ko(g, A, B);
  ok(camp === 1 && near(A.pingT, CAMP.show, 0.1), `${CAMP.kills} knockouts from the same spot: on every map for ${CAMP.show} s`);
  run(g, CAMP.show + 1); ok(!(A.pingT > 0), 'and it wears off');
  // moving on resets it
  A.body.x = A.x = A.x + CAMP.r * 3 > g.map.width - 6 ? A.x - CAMP.r * 3 : A.x + CAMP.r * 3; camp = 0;
  back(g, B); ko(g, A, B); ok(camp === 0, 'a knockout from somewhere else starts the count again');
  run(g, CAMP.within + 2); back(g, B); ko(g, A, B); ok(camp === 0, `two knockouts from one spot more than ${CAMP.within} s apart is not camping`);
  let hc = 0; const H = mk('hill', 3, { goalScale: 100 }, (e) => { if (e.e === 'camp') hc++; });
  for (let k = 0; k < 3; k++) { back(H.g, H.ps[1]); ko(H.g, H.ps[0], H.ps[1]); }
  ok(hc === 0, 'Hill Hold: holding the zone is the point, no reveal there');
}

// ------------------------------------------------------------ Duo Showdown
{
  const { g, ps } = mk('duos', 4); const [A, B, C, D] = ps;
  ok(g.mates(A, B) && g.mates(C, D) && !g.mates(A, C) && !g.enemies(A, B) && g.enemies(A, C), 'two teams of two');
  const d0 = Math.hypot(A.x - B.x, A.z - B.z), d1 = Math.min(Math.hypot(A.x - C.x, A.z - C.z), Math.hypot(A.x - D.x, A.z - D.z));
  ok(d0 < 14 && d1 > 18, `partners start together (${d0.toFixed(0)} m) and away from the other team (${d1.toFixed(0)} m)`);
  const hpB = B.hp; hit(g, A, B, 50); ok(B.hp === hpB, 'you cannot hurt your partner');
  ko(g, C, A);
  ok(!A.alive && A.duoBack && near(A.respawnT, DUO.respawn, 0.1), `down with your partner up: back in ${DUO.respawn} s`);
  run(g, DUO.respawn - 1); ok(!A.alive, 'not before the wait is over');
  run(g, 1.5); ok(A.alive && A.hp === 100, 'then back in the round with full health');
  ok(Math.hypot(A.x - B.x, A.z - B.z) < 30, `you come back by your partner (${Math.hypot(A.x - B.x, A.z - B.z).toFixed(0)} m away)`);
  ko(g, C, A);
  ok(near(A.respawnT, DUO.respawn + DUO.grow, 0.1), `the second wait is longer (${DUO.respawn + DUO.grow} s)`);
  ok(DUO.max >= DUO.respawn + DUO.grow, 'and the wait has a top');
  let ended = null; g.onEvent = (e) => { if (e.e === 'sdEnd') ended = e; };
  ko(g, C, B);
  ok(!A.alive && !B.alive && !A.duoBack && !B.duoBack, 'both down: the team is out, nobody comes back');
  run(g, 1);
  ok(ended && ended.pair === C.team, 'the other team takes the round');
  ok(C.score === 1 && D.score === 1 && A.score === 0, 'both partners get the round win');
  ok(MODES.duos.name === 'Duo Showdown' && MODES.duos.goal === 3, 'first team to 3 rounds');
}

if (fails) { console.log(`modes test FAILED: ${fails} of ${checks} checks`); process.exit(1); }
console.log(`modes test ok: ${checks} checks`);
