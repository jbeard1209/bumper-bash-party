// node throwdown/tests/sim-test.mjs : CPU vs CPU matches must finish, with real fighting in them.
import { Fight, MOVES } from '../src/sim.js';
import { makeCPU } from '../src/ai.js';
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
for (const [a, b] of [['normal', 'normal'], ['hard', 'easy'], ['pro', 'pro'], ['easy', 'hard']]) {
  for (let seed = 1; seed <= 3; seed++) {
    const F = new Fight({ p1: { cpu: true }, p2: { cpu: true } });
    const c = [makeCPU(a, seed), makeCPU(b, seed * 7 + 3)];
    let ticks = 0; const counts = {};
    while (F.phase !== 'over' && ticks < 60 * 60 * 6) {
      F.step([c[0](F, F.f[0]), c[1](F, F.f[1])]); ticks++;
      for (const e of F.events) counts[e.type] = (counts[e.type] || 0) + 1; F.events.length = 0;
    }
    ok(F.phase === 'over', `${a} v ${b} finished`);
    ok((counts.hit || 0) > 10 && (counts.block || 0) > 0, `${a} v ${b} has hits and blocks`);
    console.log(`${a} v ${b} #${seed}: ${F.winner < 0 ? 'draw' : 'winner P' + (F.winner + 1)} by ${F.result.detail} in round ${F.result.round} (${(ticks / 60).toFixed(0)}s)`, JSON.stringify(counts));
  }
}
// basic rules
{
  const F = new Fight({ introTicks: 1 }); F.step([{}, {}]); F.step([{}, {}]);
  F.f[0].x = 0; F.f[1].x = 0.8; F.f[1].st = 'duck';
  for (let i = 0; i < 12; i++) F.step([i === 0 ? { punch: true } : {}, { duck: true }]);
  ok(F.events.some((e) => e.type === 'dodge'), 'ducking dodges a jab');
  F.events.length = 0; for (let i = 0; i < 40; i++) F.step([{}, {}]);
  F.f[0].x = 0; F.f[1].x = 0.75;
  for (let i = 0; i < 20; i++) F.step([i === 0 ? { punch: true, duck: true } : {}, { duck: true }]);
  ok(F.events.some((e) => e.type === 'hit' && e.move === 'uppercut'), 'uppercut hits a ducking fighter');
}
// the named combos come out from plain button presses
for (const [name, presses] of [['One-Two', ['punch', 'punch']], ['Jab-Kick', ['punch', 'kick']], ['One-Two-Kick', ['punch', 'punch', 'kick']], ['Jab-Hook', ['punch', 'punch-back']]]) {
  const F = new Fight({ introTicks: 1 }); F.step([{}, {}]); F.step([{}, {}]);
  F.f[0].x = 0; F.f[1].x = 0.8; F.f[1].hp = 100;
  const hits = [];
  for (let i = 0; i < 160; i++) {
    const k = presses[Math.floor(i / 12)], inp = {};
    if (i % 12 === 0 && k) { if (k === 'punch-back') { inp.punch = true; inp.l = true; } else inp[k] = true; }
    F.f[1].x = F.f[0].x + 0.8; // keep the target in range
    F.step([inp, {}]);
    for (const e of F.events) if (e.type === 'hit' && e.by === 0) hits.push(e); F.events.length = 0;
  }
  ok(hits.some((e) => e.comboName === name), `${name} combo comes out (${hits.map((e) => e.move).join(' ')})`);
}
// MMA: a takedown beats a block, a duck sprawls on it; on the ground every move is stopped by the same button
{
  const run = (defInp, ticks = 40) => {
    const F = new Fight({ introTicks: 1 }); F.step([{}, {}]); F.step([{}, {}]);
    F.f[0].x = 0; F.f[1].x = 0.85; const ev = [];
    for (let i = 0; i < ticks; i++) { F.step([i === 0 ? { grab: true } : {}, defInp]); ev.push(...F.events.splice(0)); }
    return { F, ev };
  };
  const play = (F, n, f0 = () => 0, f1 = () => 0) => { const ev = []; for (let i = 0; i < n; i++) { F.step([f0(i) || {}, f1(i) || {}]); ev.push(...F.events.splice(0)); } return ev; };
  let { F, ev } = run({ block: true });
  ok(ev.some((e) => e.type === 'takedown') && F.f[0].st === 'top' && F.f[1].st === 'bottom' && F.ground.pos === 0, 'takedown beats a block and lands in guard');
  ({ F, ev } = run({ duck: true }));
  ok(ev.some((e) => e.type === 'sprawl') && F.f[0].st === 'stuffed', 'ducking sprawls on a takedown');
  ({ F } = run({ block: true }));
  const hp0 = F.f[1].hp;
  ev = play(F, 130, (i) => i % 25 === 5 && { punch: true });
  const hits = ev.filter((e) => e.type === 'hit' && e.ground).length;
  ok(hits >= 3 && F.f[1].hp < hp0 - 1, `ground strikes land (${hits} hits, ${(hp0 - F.f[1].hp).toFixed(1)} dmg)`);
  // getting up from guard: press kick; it takes a moment
  ({ F } = run({ block: true }));
  ev = play(F, 70, () => 0, (i) => i === 12 && { kick: true });
  ok(ev.some((e) => e.type === 'standUp' && e.escaped) && F.f[1].st === 'getup', 'kick from guard gets you up');
  // ...unless the top fighter presses kick in time
  ({ F } = run({ block: true }));
  ev = play(F, 70, (i) => i === 30 && { kick: true }, (i) => i === 12 && { kick: true });
  ok(ev.some((e) => e.type === 'gDefend' && e.kind === 'escape') && F.f[1].st === 'bottom', 'top fighter stops the get-up with the same button');
  // passing guard all the way to mount
  ({ F } = run({ block: true }));
  ev = play(F, 200, (i) => i % 50 === 2 && { kick: true });
  ok(F.ground && F.ground.pos === 3, `three passes take the mount (pos ${F.ground && F.ground.pos})`);
  // a submission finishes a hurt fighter, a healthy one fights out of it
  F.f[1].hp = 20; ev = play(F, 60, (i) => i === 2 && { grab: true });
  ok(ev.some((e) => e.type === 'tap') && F.result && F.result.how === 'sub', 'submission on a hurt fighter: tap');
  ({ F } = run({ block: true })); play(F, 200, (i) => i % 50 === 2 && { kick: true });
  ev = play(F, 60, (i) => i === 2 && { grab: true });
  ok(ev.some((e) => e.type === 'gSurvive') && !F.result && F.ground.pos === 1, 'healthy fighter survives the sub and scrambles to half guard');
  // sweep from guard reverses the position
  ({ F } = run({ block: true }));
  ev = play(F, 70, () => 0, (i) => i === 12 && { grab: true });
  ok(ev.some((e) => e.type === 'sweep') && F.f[1].st === 'top' && F.f[0].st === 'bottom', 'sweep from guard puts the bottom fighter on top');
  // nothing happening: the referee stands them up
  ({ F } = run({ block: true }));
  let ref = -1;
  for (let i = 0; i < 600 && ref < 0; i++) { F.step([{}, {}]); if (F.events.some((e) => e.type === 'standUp' && e.why === 'ref')) ref = i; F.events.length = 0; }
  ok(ref > 380 && ref < 460, `the referee stands them up (${ref})`);
}
// UFC rules: a knockout ends the fight; otherwise three rounds and the judges decide
{
  const F = new Fight({ introTicks: 1 }); F.step([{}, {}]); F.step([{}, {}]);
  F.f[0].x = 0; F.f[1].x = 0.95; F.f[1].hp = 0.5;
  for (let i = 0; i < 400; i++) F.step([i === 0 ? { punch: true, r: true } : {}, {}]);
  ok(F.phase === 'over' && F.result.how === 'ko' && F.round === 1 && F.winner === 0, 'a knockout ends the fight in round 1');
  const G = new Fight({ introTicks: 1 }); let t = 0;
  while (G.phase !== 'over' && t < 60 * 60 * 8) { G.step([{}, {}]); t++; }
  ok(G.phase === 'over' && G.round === 3 && G.result.how === 'draw', `nobody does anything: a draw after 3 rounds (${G.result && G.result.detail})`);
  const H = new Fight({ introTicks: 1, rounds: 5, roundTime: 10 }); t = 0;
  while (H.phase !== 'over' && t < 60 * 60 * 8) { H.step([t % 40 === 0 ? { punch: true } : {}, {}]); H.f[1].x = H.f[0].x + 0.9; t++; }
  ok(H.round === 5 && H.result.how === 'dec' && H.winner === 0 && H.result.detail === 'Unanimous decision', `5-round fight goes to the cards (${H.result.detail} ${JSON.stringify(H.result.totals)})`);
}
{ // online: the guest's copy gets the final fight stats, so both results tables match
  const F = new Fight({ introTicks: 1 }); F.step([{}, {}]); F.step([{}, {}]);
  F.f[0].stats.landed = 9; F.f[1].stats.td = 2;
  const G = new Fight({ introTicks: 1 }); G.applySnapshot(F.snapshot());
  ok(G.f[0].stats.landed === 0, 'stats stay off the wire mid-fight');
  F.finish(0, 'ko', 'Knockout'); G.applySnapshot(F.snapshot());
  ok(G.f[0].stats.landed === 9 && G.f[1].stats.td === 2 && G.result.how === 'ko', 'guest sees the final stats');
}
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
