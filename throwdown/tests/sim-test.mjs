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
    console.log(`${a} v ${b} #${seed}: winner P${F.winner + 1} rounds ${F.f[0].wins}-${F.f[1].wins} in ${(ticks / 60).toFixed(0)}s`, JSON.stringify(counts));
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
// MMA: a takedown beats a block, a duck sprawls on it, ground punches hurt, mashing gets you up
{
  const run = (defInp, ticks = 40) => {
    const F = new Fight({ introTicks: 1 }); F.step([{}, {}]); F.step([{}, {}]);
    F.f[0].x = 0; F.f[1].x = 0.85; const ev = [];
    for (let i = 0; i < ticks; i++) { F.step([i === 0 ? { grab: true } : {}, defInp]); ev.push(...F.events.splice(0)); }
    return { F, ev };
  };
  let { F, ev } = run({ block: true });
  ok(ev.some((e) => e.type === 'takedown') && F.f[0].st === 'top' && F.f[1].st === 'bottom', 'takedown beats a block');
  ({ F, ev } = run({ duck: true }));
  ok(ev.some((e) => e.type === 'sprawl') && F.f[0].st === 'stuffed', 'ducking sprawls on a takedown');
  ({ F } = run({ block: true }));
  const hp0 = F.f[1].hp; let hits = 0;
  for (let i = 0; i < 130; i++) { F.step([i >= 30 && i % 25 === 5 ? { punch: true } : {}, {}]); hits += F.events.filter((e) => e.type === 'hit' && e.ground).length; F.events.length = 0; }
  ok(hits >= 3 && F.f[1].hp < hp0 - 8, `ground and pound lands (${hits} hits, ${(hp0 - F.f[1].hp).toFixed(1)} dmg)`);
  ({ F } = run({ block: true }));
  let up = -1;
  for (let i = 0; i < 400 && up < 0; i++) { F.step([{}, i % 7 === 0 ? { punch: true } : {}]); if (F.events.some((e) => e.type === 'standUp' && e.escaped)) up = i; F.events.length = 0; }
  ok(up > 60 && up < 280, `mashing escapes the bottom (${(up / 60).toFixed(1)} s)`);
  ({ F } = run({ block: true }));
  let ref = -1;
  for (let i = 0; i < 400 && ref < 0; i++) { F.step([{}, {}]); if (F.events.some((e) => e.type === 'standUp')) ref = i; F.events.length = 0; }
  ok(ref > 200 && ref < 320, 'the referee stands them up');
}
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
