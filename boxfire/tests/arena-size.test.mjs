// Rule test: arenas fit the number of players (Dec 20). Fewer players get the walled-in middle of the
// arena, so a 1 v 1 or a match with 4 bots is not a hunt across an empty map. Checks the size rule,
// that every cut arena is still fair and fully playable, and plays short bot matches on each.
//   node boxfire/tests/arena-size.test.mjs
import { loadMap, arenaScale, sizeName, MAP_LIST, CELL, findPath, canSee, FULL_AT, MIN_SCALE, phoneHeads } from '../src/maps.js';
import { Game, MODES } from '../src/game.js';
// Fixed dice (Dec 26): bot matches roll Math.random, and a check that passes 9 runs in 10 turns other games'
// pull requests red by chance. Same deal every run; the numbers still move when the game changes.
{ let seed = 20261226; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }


let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  ✗ ' + msg); } };

// ---- the size rule
ok(arenaScale(2, 'frenzy', 'sunbaked') === MIN_SCALE && arenaScale(2, 'frenzy', 'killhouse') === MIN_SCALE, '1 v 1 uses the smallest arena');
// Dec 26: the size depends on the arena too. An open arena needs more room per player than a walled one,
// so with the same players a walled arena is cut down further than an open one.
ok(arenaScale(6, 'frenzy', 'sunbaked') > arenaScale(6, 'frenzy', 'killhouse'), 'with 6 players an open arena keeps more of itself than a walled one');
ok(arenaScale(FULL_AT, 'frenzy') === 1 && arenaScale(10, 'frenzy') === 1, `${FULL_AT}+ players use the whole arena`);
for (let n = 2; n < 10; n++) ok(arenaScale(n + 1, 'frenzy') >= arenaScale(n, 'frenzy'), `more players never means a smaller arena (${n} -> ${n + 1})`);
ok(arenaScale(5, 'frenzy') < arenaScale(9, 'frenzy'), 'you + 4 bots plays on a smaller arena than you + 8 bots');
ok(arenaScale(4, 'squad') < 1 && arenaScale(4, 'squad') > arenaScale(2, 'squad'), '2 v 2 sits between 1 v 1 and full size');
ok(arenaScale(2, 'siege') === 1, 'Bot Siege always uses the whole arena');
ok(sizeName(1) === 'Full' && sizeName(0.5) === 'Small', 'size names');

// ---- every arena at every size is fair and playable
const SEEDS = { remix: [11, 222, 3333, 44444, 555555] };
for (const { id } of MAP_LIST) for (const seed of SEEDS[id] || [1]) {
  const full = loadMap(id, seed, 1);
  const sym = (m) => { for (let i = 0, N = m.W * m.D; i < N; i++) if (m.h[i] !== m.h[N - 1 - i]) return false; return true; };
  let prevW = 0;
  for (let n = 2; n <= FULL_AT; n++) {
    const scale = arenaScale(n, 'frenzy', id), m = loadMap(id, seed, scale), tag = `${id}${id === 'remix' ? '#' + seed : ''} for ${n} players (${m.W}x${m.D} of ${full.W}x${full.D})`;
    ok(m.W <= full.W && m.D <= full.D && m.W >= prevW, `${tag}: size steps up with players`); prevW = m.W;
    if (n === 2) ok(m.W * m.D <= full.W * full.D * 0.5, `${tag}: a duel gets at most half the floor`);
    if (n === FULL_AT) ok(m.W === full.W && m.D === full.D, `${tag}: full size`);
    ok((full.W - m.W) % 2 === 0 && (full.D - m.D) % 2 === 0, `${tag}: cut is centred`);
    if (sym(full)) ok(sym(m), `${tag}: both sides are still the same`);
    let walled = true;
    for (let x = 0; x < m.W; x++) if (m.h[x] < 5 || m.h[(m.D - 1) * m.W + x] < 5) walled = false;
    for (let z = 0; z < m.D; z++) if (m.h[z * m.W] < 5 || m.h[z * m.W + m.W - 1] < 5) walled = false;
    ok(walled, `${tag}: walled in all round`);
    ok(m.spawns.length >= 40, `${tag}: enough spawn spots (${m.spawns.length})`);
    const cell = (p) => Math.floor(p.z / CELL) * m.W + Math.floor(p.x / CELL);
    if (scale < 1) ok(m.pickups.length >= 1 && m.pickups.every((p) => m.navOk[cell(p)]), `${tag}: every pickup can be reached`);
    if (scale < 1) ok(m.hills.length >= 1 && m.hills.every((h) => m.navOk[cell(h)] || h.walk), `${tag}: every zone can be reached`);
    ok(m.hills.every((h) => h.x > CELL && h.z > CELL && h.x < m.width - CELL && h.z < m.depth - CELL), `${tag}: zones are inside the walls`);
    // one connected arena: a path from the first spawn to a spread of others
    const a = m.spawns[0]; let linked = true;
    for (let k = 1; k < m.spawns.length; k += Math.ceil(m.spawns.length / 12)) { const b = m.spawns[k]; const path = findPath(m, a.x, a.z, b.x, b.z); if (!path) linked = false; }
    ok(linked, `${tag}: you can walk everywhere`);
    // fair starts: from any spawn there is another one well away and out of sight
    let lonely = 0;
    for (const s of m.spawns) if (!m.spawns.some((t) => Math.hypot(t.x - s.x, t.z - s.z) > 18 && !canSee(m, { x: s.x, y: s.y + 1.6, z: s.z }, { x: t.x, y: t.y + 1.6, z: t.z }))) lonely++;
    ok(lonely <= m.spawns.length * 0.05, `${tag}: nearly every spawn has a far, hidden spawn for the other side (${lonely} of ${m.spawns.length} without)`);
  }
}

// ---- short bot matches on the small arenas: they run, people meet, nobody spawns on top of an enemy
const first = []; let spawnsN = 0, spawnsClose = 0;
for (const { id } of MAP_LIST) for (const [mode, n] of [['frenzy', 2], ['squad', 4], ['frenzy', 5], ['hill', 2], ['ladder', 4], ['showdown', 2], ['defuse', 4], ['duos', 4]]) {
  const scale = arenaScale(n, mode, id), map = loadMap(id, 777, scale);
  let g, kills = 0, firstHit = null;
  g = new Game(map, { mode, bots: n, difficulty: 'normal', goalScale: 50 }, { authority: true, onEvent: (e) => {
    if (e.e === 'kill') kills++;
    if (e.e === 'hit' && e.att > 0 && firstHit === null) firstHit = g.time;
    if (e.e === 'spawn' && g) { const me = g.byId(e.id); if (g.mode.rounds || g.mode.br) return; let c = 1e9; for (const q of g.players) if (q.alive && q.id !== e.id && (!g.mode.teams || q.team !== me.team)) c = Math.min(c, Math.hypot(q.x - e.x, q.z - e.z)); spawnsN++; if (c < 6) spawnsClose++; }
  } });
  g.fillBots(n);
  let err = null;
  try { for (let t = 0; t < 150 * 30 && !g.over; t++) g.update(1 / 30); } catch (e) { err = e; }
  const tag = `${MODES[mode].name} with ${n} on ${id} (${map.W}x${map.D})`;
  ok(!err, `${tag}: runs without errors${err ? ' (' + err.message + ')' : ''}`);
  ok(firstHit !== null && firstHit < 90, `${tag}: first contact inside 90 seconds (${firstHit === null ? 'never' : firstHit.toFixed(1) + 's'})`);
  ok(kills > 0, `${tag}: someone scores`);
  if (firstHit !== null) first.push(firstHit - 3);
}
first.sort((a, b) => a - b);
// respawns next to an enemy must stay rare (the full 34x34 arena with 9 players measures about 2% here)
ok(spawnsClose <= spawnsN * 0.02, `small arenas: respawns within 6 m of an enemy stay under 2% (${spawnsClose} of ${spawnsN})`);
console.log(`respawns within 6 m of an enemy on the small arenas: ${spawnsClose} of ${spawnsN}`);
console.log(`bot matches: first contact after the countdown, median ${first[first.length >> 1].toFixed(1)}s, slowest ${first[first.length - 1].toFixed(1)}s (${first.length} matches)`);
// ---- no launch pads anywhere (removed Dec 21), and nothing that matters is left where only a pad led
{
  let pads = 0, stranded = 0, things = 0;
  for (const { id } of MAP_LIST) for (const seed of [3, 77]) for (const sc of [1, 0.75, 0.5]) {
    const map = loadMap(id, seed, sc);
    pads += map.pad.reduce((a, b) => a + b, 0);
    const walk = (p) => { for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (map.navOk[(Math.floor(p.z / CELL) + dz) * map.W + Math.floor(p.x / CELL) + dx]) return true; return false; };
    for (const p of [...map.pickups, ...map.hills]) { things++; if (!walk(p.walk || p)) stranded++; }
    ok(map.hills.length >= 1, `${id} at ${sc}: has a zone`);
  }
  ok(pads === 0, `no arena has a launch pad (${pads} found)`);
  ok(stranded === 0, `every pickup and zone can be walked to (${stranded} of ${things} stranded)`);
  console.log(`launch pads: ${pads}; pickups and zones out of reach: ${stranded} of ${things}`);
}
// ---- phones get a tighter arena (Dec 21): never bigger than the computer's, a real step smaller with 6+ players
{
  let line = [];
  for (let n = 2; n <= 10; n++) for (const mode of ['frenzy', 'squad', 'hill']) {
    const a = arenaScale(n, mode), b = arenaScale(phoneHeads(n), mode);
    ok(b <= a + 1e-9 && b >= MIN_SCALE - 1e-9, `${mode} with ${n}: the phone arena (${b.toFixed(2)}) is not bigger than the computer's (${a.toFixed(2)})`);
    if (mode === 'squad') line.push(`${n}: ${a.toFixed(2)} -> ${b.toFixed(2)}`);
  }
  ok(arenaScale(phoneHeads(8), 'squad') <= 0.9 && arenaScale(phoneHeads(10), 'squad') < 1, 'with 8 or 10 players a phone no longer gets the full-size arena');
  console.log(`arena scale, computer -> phone, by players: ${line.join(', ')}`);
}
console.log(fails ? `\nARENA SIZE TEST FAILED: ${fails} of ${checks} checks` : `\narena size test ok: ${checks} checks`);
process.exit(fails ? 1 : 0);
