// Rule test for the Turbo Goal bots (turbo-goal/src/bots.js). No browser.
// Run: node turbo-goal/tests/bots.test.mjs
// Checks the three things players asked for: no goalie and nobody camping in the net, every bot
// takes every job in turn, bots drive as fast as a person can, and higher levels win by being
// smarter (they all share the same top speed).
import { register } from 'node:module';
const three = new URL('../../vendor/three.module.js', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`export function resolve(s,c,n){return s==='three'?{url:${JSON.stringify(three)},shortCircuit:true}:n(s,c)}`));
const { Game } = await import('../src/game.js');
const { BotBrain, assignRoles, predictBall, SKILLS, LEVELS, COVER_MIN } = await import('../src/bots.js');
const { BOOST_MAX, blankInput } = await import('../src/physics.js');

// same seeded random for every run so the result does not change between runs
let seed = 12345;
Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

let n = 0, bad = 0;
const check = (name, ok, extra = '') => { n++; if (!ok) bad++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${extra ? '  ' + extra : ''}`); };

function match(size, skill, minutes, each, perTeam) {
  const players = [];
  for (let t = 0; t < 2; t++) for (let i = 0; i < size; i++) players.push({ name: `B${t}${i}`, team: t, bot: true, skill: perTeam ? perTeam[t] : skill });
  const game = new Game({ arena: 'sunset', mode: 'classic', minutes, players, replays: false });
  const brains = game.cars.map((c) => new BotBrain(c, game));
  const preds = game.balls.map(() => []);
  const dt = 1 / 60;
  for (let f = 0; f < (minutes + 3) * 60 * 60 && game.phase !== 'ended'; f++) {
    if (game.phase === 'replay') game.phaseT = 0;
    game.balls.forEach((b, i) => predictBall(game, b, preds[i]));
    const roles = assignRoles(game);
    game.update(dt, (st) => { for (const c of game.cars) brains[c.id].update(st, preds, roles); });
    game.events.length = 0;
    if (game.phase === 'play') each(game, roles, dt);
  }
  return game;
}

console.log('1. same car, same speed: every level may use full speed and boost');
for (const id of LEVELS) check(`${id}: no speed cap`, SKILLS[id].speed === 1, `speed ${SKILLS[id].speed}`);
{
  // a person holding forward + boost on an open pitch, against a bot of each level heading for a far spot
  const solo = (skill, human) => {
    const game = new Game({ arena: 'titan', mode: 'practice', minutes: 1, players: [{ name: 'A', team: 0, bot: !human, skill }] });
    const c = game.cars[0]; game.phase = 'play';
    game.balls[0].pos.set(30, 2, 60); game.balls[0].vel.set(0, 0, 0);
    c.pos.set(0, c.pos.y, -60); c.vel.set(0, 0, 0); c.boost = 100;
    const brain = human ? null : new BotBrain(c, game);
    const role = new Map([[c, 'cover']]);
    let top = 0, t = 0; const z0 = c.pos.z;
    for (; t < 2.5; t += 1 / 60) {
      game.balls[0].pos.set(0, 2, 60); game.balls[0].vel.set(0, 0, 0);
      const pred = [[]]; predictBall(game, game.balls[0], pred[0]);
      game.update(1 / 60, (st) => { if (human) c.input = { ...blankInput(), throttle: 1, boost: true }; else brain.update(st, pred, role); });
      top = Math.max(top, c.vel.length());
    }
    return { top, dist: c.pos.z - z0 };
  };
  const me = solo('pro', true);
  console.log(`     person: top ${me.top.toFixed(1)} m/s, ${me.dist.toFixed(1)} m in 2.5 s`);
  for (const id of LEVELS) {
    const b = solo(id, false);
    const min = { beginner: 0.7, rookie: 0.8, pro: 0.9 }[id] || 0.95; // lower levels react later and spend boost less freely, so they get going a little later
    check(`${id} bot reaches a person's top speed and keeps up off the line`, b.dist >= me.dist * min && b.top >= me.top * 0.95, `top ${b.top.toFixed(1)} m/s, ${b.dist.toFixed(1)} m`);
  }
}

console.log('2. no goalie, nobody camps, everyone rotates (3v3 and 2v2 bot matches)');
for (const [size, skill] of [[3, 'pro'], [3, 'rookie'], [2, 'allstar']]) {
  const st = new Map();
  let far = 0, seen = new Set(), maxV = 0;
  const g = match(size, skill, 3, (game, roles, dt) => {
    const A = game.arena, ball = game.balls[0];
    for (const c of game.cars) {
      if (!c.alive) continue;
      const s = st.get(c) || st.set(c, { attack: 0, trail: 0, camp: 0, campRun: 0, worst: 0, t: 0 }).get(c);
      const r = roles.get(c); if (!r) continue; // respawned this frame
      seen.add(r);
      const ownZ = c.team === 0 ? -A.hz : A.hz;
      s.t += dt; if (r === 'attack' || r === 'clear') s.attack += dt; else s.trail += dt;
      // camping = sitting near our own goal line while the ball is in the other half
      const ballFar = Math.abs(ball.pos.z - ownZ) > A.hz * 1.1;
      if (ballFar) far += dt / game.cars.length;
      if (ballFar && Math.abs(c.pos.z - ownZ) < COVER_MIN - 4 && c.vel.length() < 6) { s.camp += dt; s.campRun += dt; s.worst = Math.max(s.worst, s.campRun); } else s.campRun = 0;
      maxV = Math.max(maxV, c.vel.length());
    }
  });
  const all = [...st.values()];
  const tag = `${size}v${size} ${skill}`;
  check(`${tag}: roles are only attack / clear / support / cover`, [...seen].every((r) => ['attack', 'clear', 'support', 'cover'].includes(r)), [...seen].join(' '));
  const minAtk = Math.min(...all.map((s) => s.attack / s.t)), maxAtk = Math.max(...all.map((s) => s.attack / s.t));
  check(`${tag}: every bot takes the attack in turn`, minAtk > 0.6 / size * 0.5 && maxAtk < 0.75, `attack share ${(minAtk * 100).toFixed(0)}% to ${(maxAtk * 100).toFixed(0)}%`);
  const camp = Math.max(...all.map((s) => s.camp / Math.max(far, 1)));
  const worst = Math.max(...all.map((s) => s.worst));
  check(`${tag}: nobody waits by the net while the ball is upfield`, camp < 0.1 && worst < 3, `worst bot ${(camp * 100).toFixed(1)}% of that time, longest stay ${worst.toFixed(1)} s`);
  check(`${tag}: bots reach boost speed in play`, maxV > BOOST_MAX * 0.95, `fastest ${maxV.toFixed(1)} of ${BOOST_MAX} m/s`);
  check(`${tag}: match finishes with a winner`, g.phase === 'ended' && g.score[0] !== g.score[1], `${g.score[0]}-${g.score[1]}`);
}

console.log('3. higher levels are smarter, not faster');
{
  const L = LEVELS.map((id) => SKILLS[id]);
  check('each level reads the ball path at least as well as the one below', L.every((s, i) => !i || s.read >= L[i - 1].read), L.map((s) => s.read).join(' '));
  check('each level leaves its spot to chase no more than the one below', L.every((s, i) => !i || s.chase <= L[i - 1].chase), L.map((s) => s.chase).join(' '));
  check('each level guards its own net at least as well as the one below', L.every((s, i) => !i || (s.guard || 0) >= (L[i - 1].guard || 0)), L.map((s) => s.guard || 0).join(' '));
  // seeded 1v1 series at least two levels apart, sides swapped every match (adjacent levels are
  // closer than 20 matches can show reliably)
  const series = (a, b, N) => {
    const w = [0, 0], gl = [0, 0];
    for (let m = 0; m < N; m++) {
      const flip = m % 2;
      const g = match(1, null, 2, () => {}, [flip ? b : a, flip ? a : b]);
      const sa = g.score[flip ? 1 : 0], sb = g.score[flip ? 0 : 1];
      gl[0] += sa; gl[1] += sb; if (sa !== sb) w[sa > sb ? 0 : 1]++;
    }
    return { w, gl };
  };
  for (const [a, b] of [['pro', 'beginner'], ['allstar', 'rookie'], ['legend', 'rookie']]) {
    const r = series(a, b, 20);
    check(`${a} beats ${b} over 20 matches at the same top speed`, r.w[0] > r.w[1] + 2 && r.gl[0] > r.gl[1], `${r.w[0]}-${r.w[1]}, goals ${r.gl[0]}-${r.gl[1]}`);
  }
}

console.log(`\n${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
