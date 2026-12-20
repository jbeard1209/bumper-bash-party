// node throwdown/tests/sim-test.mjs : CPU vs CPU matches must finish, with real fighting in them.
import { Fight, MOVES, SUBS, groundMoves } from '../src/sim.js';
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
// MMA: a takedown beats a block, a duck sprawls on it; on the ground DEFEND (tapped in the green) stops a move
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
  // ...unless the top fighter taps DEFEND while the bar is in the green
  ({ F } = run({ block: true }));
  ev = play(F, 70, (i) => i === 12 + 26 && { block: true }, (i) => i === 12 && { kick: true });
  ok(ev.some((e) => e.type === 'gDefend' && e.kind === 'escape') && F.f[1].st === 'bottom', 'top fighter stops the get-up with DEFEND in the green');
  // too early: no second try, the get-up goes through
  ({ F } = run({ block: true }));
  ev = play(F, 70, (i) => (i === 15 || i === 40) && { block: true }, (i) => i === 12 && { kick: true });
  ok(ev.some((e) => e.type === 'gMiss' && e.why === 'early') && !ev.some((e) => e.type === 'gDefend') && ev.some((e) => e.type === 'standUp'), 'DEFEND too early misses, one try only');
  // passing guard all the way to mount, then the back
  ({ F } = run({ block: true }));
  ev = play(F, 150, (i) => i % 50 === 2 && { kick: true });
  ok(F.ground && F.ground.pos === 3, `three passes take the mount (pos ${F.ground && F.ground.pos})`);
  const mountF = () => { const r = run({ block: true }); play(r.F, 150, (i) => i % 50 === 2 && { kick: true }); return r.F; };
  F = mountF(); play(F, 60, (i) => i === 2 && { kick: true });
  ok(F.ground && F.ground.pos === 4, 'kick from mount takes the back');
  // submissions: a setup, then it locks in, then a struggle; the danger bar filling is the tap
  const escaper = (F, who, every = 9, wrong = false) => (i) => { const A = F.ground && F.ground.act; if (!A || A.phase !== 'lock' || A.who === who || i % every) return 0; const want = (wrong ? ['punch', 'kick', 'grab', 'block'].find((k) => k !== require_want(A)) : require_want(A)); return { [want]: true }; };
  const require_want = (A) => SUBS[A.sub].esc[A.step][0];
  F = mountF(); F.f[1].hp = 25;
  ev = play(F, 44 + 4, (i) => i === 2 && { grab: true });
  ok(ev.some((e) => e.type === 'gStart' && e.sub === 'armbar') && ev.some((e) => e.type === 'gLock'), 'armbar from mount: set up, then locked in');
  ev = []; for (let i = 0; i < 600 && !ev.some((e) => e.type === 'tap'); i++) ev.push(...play(F, 1, () => i % 12 === 0 && { grab: true }));
  const tapT = ev.findIndex((e) => e.type === 'tap');
  console.log(`  (tapped after ${(ev.length && tapT >= 0 ? (F.tick) : 0)} ticks of fight)`);
  ok(tapT >= 0 && F.result && F.result.how === 'sub' && /armbar/.test(F.result.detail), `hurt and not defending: taps (${F.result && F.result.detail})`);
  ok(F.ground && F.ground.done && F.f[1].st === 'bottom', 'the tap stays on screen (still in the submission)');
  play(F, 120); ok(!F.ground && F.f[0].st === 'win', 'then the winner gets up');
  F = mountF();
  ev = []; for (let i = 0; i < 900 && !ev.some((e) => e.type === 'gEscape' || e.type === 'tap'); i++) ev.push(...play(F, 1, () => (i === 2 || (i > 50 && i % 12 === 0)) && { grab: true }, () => escaper(F, 1, 11)(i)));
  ok(ev.some((e) => e.type === 'gEscape') && !F.result, `fresh fighter who works the escape gets out (${ev.filter((e) => e.type === 'gStep').length} steps)`);
  ok(F.ground && F.ground.top === 1 && F.ground.pos === 0, 'escaping the mounted armbar (hitchhiker) ends on top in guard');
  F = mountF();
  ev = play(F, 200, (i) => i === 2 && { grab: true }, (i) => i > 50 && escaper(F, 1, 25, true)(i));
  ok(ev.some((e) => e.type === 'gWrong'), 'the wrong escape button is punished');
  F = mountF();
  ev = play(F, 60, (i) => i === 2 && { grab: true }, (i) => i === 2 + 30 && { block: true });
  ok(ev.some((e) => e.type === 'gDefend' && e.kind === 'sub') && !F.ground.act, 'DEFEND in the green stops the setup');
  // every position offers its own submissions
  const names = new Set(); for (const r of ['top', 'bot']) for (let p = 0; p < 5; p++) for (const m of groundMoves(r, p)) if (m.kind === 'sub') names.add(m.sub);
  ok(names.size >= 9, `${names.size} different submissions: ${[...names].join(', ')}`);
  // sweep from guard reverses the position
  ({ F } = run({ block: true }));
  ev = play(F, 70, () => 0, (i) => i === 12 && { punch: true });
  ok(ev.some((e) => e.type === 'sweep') && F.f[1].st === 'top' && F.f[0].st === 'bottom', 'sweep from guard puts the bottom fighter on top');
  // nobody passes through anybody: a sweep right at the ropes keeps each fighter on their own side,
  // the takedown slam closes the gap smoothly, and a stand-up backs off a step instead of teleporting
  for (const side of [-1, 1]) {
    ({ F } = run({ block: true }));
    const shift = side * 3.4 - F.f[1].x; for (const f of F.f) f.x += shift;
    let maxStep = 0, crossed = false; const s0 = Math.sign(F.f[1].x - F.f[0].x);
    for (let i = 0; i < 160; i++) {
      const px = F.f.map((f) => f.x); play(F, 1, () => 0, (k) => i === 12 && { punch: true });
      maxStep = Math.max(maxStep, ...F.f.map((f, k) => Math.abs(f.x - px[k])));
      if (Math.sign(F.f[1].x - F.f[0].x) !== s0) crossed = true;
    }
    ok(F.f[1].st === 'top', 'the sweep at the ropes happened');
    ok(!crossed && maxStep < 0.07, `sweep at the ${side < 0 ? 'left' : 'right'} ropes: no side swap, biggest step ${maxStep.toFixed(3)} m`);
  }
  {
    const T2 = new Fight({ introTicks: 1 }); T2.step([{}, {}]); T2.f[0].x = -0.5; T2.f[1].x = 0.5; T2.f[0].face = 1; T2.f[1].face = -1;
    T2.goGround(T2.f[0], T2.f[1], 2, 0); let maxStep = 0;
    for (let i = 0; i < 60; i++) { const px = T2.f[0].x; T2.step([{}, {}]); maxStep = Math.max(maxStep, Math.abs(T2.f[0].x - px)); }
    ok(maxStep < 0.07 && Math.abs(T2.f[1].x - T2.f[0].x - 0.4) < 0.01, `the slam closes a 1 m gap smoothly (biggest step ${maxStep.toFixed(3)} m)`);
    T2.standUp(T2.f[1], T2.f[0], 'ref'); maxStep = 0;
    for (let i = 0; i < 40; i++) { const px = T2.f.map((f) => f.x); T2.step([{}, {}]); maxStep = Math.max(maxStep, ...T2.f.map((f, k) => Math.abs(f.x - px[k]))); }
    ok(maxStep < 0.07 && T2.f[1].x - T2.f[0].x > 0.6, `a stand-up backs off smoothly (biggest step ${maxStep.toFixed(3)} m)`);
  }
  // online: the ground state, a submission struggle included, survives a snapshot
  F = mountF(); play(F, 60, (i) => i === 2 && { grab: true });
  { const G2 = new Fight({ introTicks: 1 }); G2.applySnapshot(JSON.parse(JSON.stringify(F.snapshot())));
    ok(G2.ground && G2.ground.act && G2.ground.act.phase === 'lock' && G2.ground.act.sub === 'armbar' && G2.ground.pos === 3, 'snapshot carries the submission struggle'); }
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
