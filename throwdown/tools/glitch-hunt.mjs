// Glitch hunt: drives the real game page (sim + 3D fighters) through CPU-vs-CPU fights and through every
// ground position, move, submission (defended / escaped / tapped), sweep, escape, stand-up, pounce, KO and
// round end, stepping one sim tick at a time. Each tick it measures the two skeletons and reports:
//   overlap   one body passing through the other (capsules around torso, head and limbs)
//   jump      a fighter's root or body sliding further in one tick than a body can move (teleport / snap)
//   pop       a body part jumping in one tick on a clip change (animation pop)
//   floor     the body sinking into the mat
//   stuck     a ground move or state that stops progressing
// Usage: node tools/glitch-hunt.mjs [fights-per-level=2] [--only=scenario-substring] [--shots]
// Needs a static server at the repo root: python3 -m http.server 8123
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const FIGHTS = +(args.find((a) => /^\d+$/.test(a)) || 2);
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7);
const SKIP = (args.find((a) => a.startsWith('--skip=')) || '').slice(7);
const SHOTS = args.includes('--shots');
const URL = process.env.TD_URL || 'http://localhost:8123/throwdown/index.html?dev';

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await browser.newPage({ viewport: { width: 844, height: 390 } });
const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
await pg.goto(URL);
await pg.waitForFunction(() => window.__td && window.__td.app, null, { timeout: 90000 });
await pg.evaluate(async () => {
  const T = window.__td; document.getElementById('fe-boot')?.remove();
  await T.GO.setup({ dataset: { kind: 'cpu' } }); T.ACT.go(); await new Promise((r) => setTimeout(r, 400));
  T.app.paused = true;
  const { makeCPU } = await import('./src/ai.js');
  const { groundMoves, SUBS } = await import('./src/grapple.js');
  const THREE = await import('three');
  const V = (b) => b.getWorldPosition(new THREE.Vector3());
  // capsules: [from, to, radius, core?]
  const CAPS = [['pelvis', 'neck_01', 0.12, 1], ['Head', null, 0.1, 1], ['upperarm_l', 'lowerarm_l', 0.045], ['lowerarm_l', 'hand_l', 0.04], ['upperarm_r', 'lowerarm_r', 0.045], ['lowerarm_r', 'hand_r', 0.04],
    ['thigh_l', 'calf_l', 0.07], ['calf_l', 'foot_l', 0.05], ['thigh_r', 'calf_r', 0.07], ['calf_r', 'foot_r', 0.05]];
  const TRACK = ['pelvis', 'Head', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'spine_03'];
  function caps(v) {
    v.model.updateMatrixWorld(true);
    return CAPS.map(([a, b, r, core]) => {
      const p = V(v.bones[a]);
      let q;
      if (b) q = V(v.bones[b]);
      else { const n = V(v.bones.neck_01); q = p.clone().add(p.clone().sub(n).normalize().multiplyScalar(0.12)); }
      return { a: p, b: q, r, core: !!core, n: a.replace(/_0?\d?$/, '') };
    });
  }
  // closest distance between segments p1-q1 and p2-q2
  function segDist(p1, q1, p2, q2) {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r); let s, t;
    if (a < 1e-9 && e < 1e-9) return r.length();
    if (a < 1e-9) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
    else {
      const c = d1.dot(r);
      if (e < 1e-9) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else { const b = d1.dot(d2), den = a * e - b * b; s = den !== 0 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); } }
    }
    return p1.clone().add(d1.multiplyScalar(s)).distanceTo(p2.clone().add(d2.multiplyScalar(t)));
  }
  const H = window.__G = { dbg: true, dbgs: [], issues: {}, ticks: 0, scen: '', prev: null, makeCPU, groundMoves, SUBS };
  function ctx(F) {
    const g = F.ground, A = g && g.act;
    const v = T.app.views;
    return `${F.f[0].st}/${F.f[1].st}` + (g ? ` pos${g.pos}${A ? ' ' + A.kind + ':' + (A.sub || A.name) + ':' + A.phase : ''}${g.done ? ' tap' : ''}` : '') + ` [${v[0].curName}|${v[1].curName}]`;
  }
  function note(kind, sev, F, extra = '') {
    const c = ctx(F), key = kind + ' | ' + c + (extra ? ' | ' + extra : '');
    H.scenSet = H.scenSet || {}; (H.scenSet[key] = H.scenSet[key] || new Set()).add(H.scen.split(' ').slice(0, 3).join(' '));
    const it = H.issues[key] || (H.issues[key] = { kind, n: 0, max: 0, ex: '', scen: H.scen, snap: null, tick: 0 });
    it.n++;
    if (sev > it.max) { it.max = sev; it.ex = c; it.scen = H.scen; it.tick = H.ticks; it.snap = JSON.stringify(F.snapshot()); }
  }
  H.measure = (F, dt) => {
    for (let q = 0; q < 2; q++) T.app.views[q].update(F.f[q], dt, F.phase, F.ground);
    T.R.updateCamera(F.f, dt, 'fight');
    const v = T.app.views, C = [caps(v[0]), caps(v[1])];
    // 1. overlap between bodies
    let worst = { core: 0, limbCore: 0, limb: 0 }, wn = { core: '', limbCore: '', limb: '' };
    for (const a of C[0]) for (const b of C[1]) {
      const pen = a.r + b.r - segDist(a.a, a.b, b.a, b.b);
      const cls = a.core && b.core ? 'core' : a.core || b.core ? 'limbCore' : 'limb';
      if (pen > worst[cls]) { worst[cls] = pen; wn[cls] = a.n + '~' + b.n; }
    }
    if (worst.core > 0.06) note('overlap-body', worst.core, F, wn.core);
    if (worst.limbCore > 0.07) note('overlap-limb-in-body', worst.limbCore, F, wn.limbCore);
    if (worst.limb > 0.08) note('overlap-limbs', worst.limb, F, wn.limb);
    // 2. jumps and pops, 3. floor
    const now = v.map((w) => ({ root: w.root.position.clone(), ry: w.root.rotation.y, b: TRACK.map((n) => V(w.bones[n])), key: w.curKey, clip: w.curName }));
    for (let q = 0; q < 2; q++) {
      const p = H.prev && H.prev[q], N = now[q];
      if (p && !(T.app.fight.phase === 'intro' && T.app.fight.phaseT < 3)) {
        const dr = N.root.distanceTo(p.root); if (dr > 0.09) note('jump-root', dr, F, 'f' + q);
        const dy = Math.abs(Math.atan2(Math.sin(N.ry - p.ry), Math.cos(N.ry - p.ry))); if (dy > 0.4) note('jump-turn', dy, F, 'f' + q);
        const pl = N.b[0].distanceTo(p.b[0]), hd = N.b[1].distanceTo(p.b[1]);
        const sw = p.clip !== N.clip ? ` ${p.clip}->${N.clip}` : '';
        if (pl > 0.12) note('pop-hips', pl, F, 'f' + q + sw);
        if (hd > 0.16) note('pop-head', hd, F, 'f' + q + sw);
      }
      const lowP = N.b[0].y, lowH = N.b[1].y;
      if (lowP < 0.04 || lowH < 0.05) note('floor', 0.05 - Math.min(lowP, lowH), F, 'f' + q);
      const minY = Math.min(...N.b.map((b) => b.y)); if (minY < -0.06) { note('floor-limb', -minY, F, 'f' + q + ' ' + TRACK[N.b.findIndex((b) => b.y === minY)]); if (H.dbg && H.dbgs.length < 3) H.dbgs.push(H.hist ? H.hist[q].filter((_, k) => k % 3 === 0).join(' ') : ''); if (H.dbg) H.dbgs.push(`${H.scen} t${H.ticks} f${q} x${F.f[q].x.toFixed(2)} face${F.f[q].face} rot${v[q].root.rotation.y.toFixed(2)} flip${(v[q].flipT||0).toFixed(2)} gOff${v[q].gOff.toFixed(2)} root ${v[q].root.position.toArray().map((a)=>a.toFixed(2))} clip ${v[q].curName} st ${F.f[q].st} gpos ${F.ground && F.ground.pos} ys ${N.b.map((b) => b.y.toFixed(2))}`); }
    }
    H.prev = now;
    H.hist = H.hist || [[], []]; for (let q = 0; q < 2; q++) { H.hist[q].push(F.f[q].st + ':' + v[q].curName + ':' + F.f[q].sf); if (H.hist[q].length > 50) H.hist[q].shift(); }
  };
  // one sim tick plus the views, with stuck checks
  H.tick = (inp) => {
    const F = T.app.fight;
    T.step(1, inp);
    H.ticks++;
    const g = F.ground, A = g && g.act;
    const sig = A ? A.kind + A.phase + A.t : '';
    if (A && !F.hitstop && F.phase === 'fight' && sig === H.lastSig) { H.same = (H.same || 0) + 1; if (H.same === 90) note('stuck-act', 1, F); } else H.same = 0;
    H.lastSig = sig;
    for (const f of F.f) {
      f._stT = f._lastSt === f.st ? (f._stT || 0) + 1 : 0; f._lastSt = f.st;
      if (f._stT === 400 && !['idle', 'walk', 'block', 'duck', 'top', 'bottom', 'win', 'ko'].includes(f.st)) note('stuck-state', 1, F, f.st);
    }
    if (g && g.t > 2000) note('stuck-ground', 1, F);
    H.measure(F, 1 / 60);
  };
  H.fresh = async (picks, scen) => {
    const all = T.allFighters(); await T.setLooks(all[picks[0] % all.length], all[picks[1] % all.length]);
    T.app.picks = picks; await T.GO.setup({ dataset: { kind: 'cpu' } }); T.ACT.go(); await new Promise((r) => setTimeout(r, 150));
    T.app.paused = true; H.scen = scen; H.prev = null; H.same = 0;
    const F = T.app.fight;
    while (F.phase === 'intro') H.tick([{}, {}]);
    return F;
  };
});

const N_FIGHTERS = await pg.evaluate(() => window.__td.allFighters().length);
const pairs = [[0, 1], [1, 0], [2, 3], [4, 5], [3, 0], [1, 2]].filter(([a, b]) => a < N_FIGHTERS && b < N_FIGHTERS);
const scenarios = [];
// A. full fights, CPU vs CPU, every level
for (const lv of ['easy', 'normal', 'hard', 'pro']) for (let k = 0; k < FIGHTS; k++) scenarios.push({ name: `fight ${lv}#${k}`, pair: pairs[k % pairs.length], kind: 'fight', lv, seed: k * 7 + 3 });
// B. every ground move from every position, both seats, three spots in the ring
for (let pos = 0; pos < 5; pos++) for (const role of ['top', 'bot']) scenarios.push({ name: `moves pos${pos} ${role}`, kind: 'moves', pos, role });
// C. specials
for (const s of ['takedown', 'takedown-wall', 'pounce', 'refstand', 'gnp-tko', 'round-end-ground', 'tap-release', 'circle-out', 'walk-into', 'knockdown-wall', 'ground-cpu']) scenarios.push({ name: s, kind: s });

for (const sc of scenarios) {
  if (ONLY && !ONLY.split(',').some((o) => sc.name.includes(o))) continue;
  if (SKIP && SKIP.split(',').some((o) => sc.name.includes(o))) continue;
  const t0 = Date.now();
  const res = await pg.evaluate(async (sc) => {
    const H = window.__G, T = window.__td;
    const idle = () => [{}, {}];
    const run = (n, inpF) => { for (let i = 0; i < n; i++) { const F = T.app.fight; if (F.phase === 'over') return; H.tick(inpF ? inpF(F, i) : idle()); } };
    const ground = async (pos, topI, x = 0, scen = sc.name) => {
      const F = await H.fresh(sc.pair || [0, 1], scen);
      const a = F.f[topI], d = F.f[1 - topI];
      d.x = x; a.x = x - (d.x >= 0 ? 1 : -1) * 0.4 * (topI ? -1 : 1);
      a.x = x - 0.4 * (topI === 0 ? 1 : -1); a.face = topI === 0 ? 1 : -1; d.face = -a.face;
      F.goGround(a, d, pos, 27); F.ground.t = 27; H.prev = null; run(40); return F;
    };
    const press = (who, k, down) => (F, i) => { const o = [{}, {}]; if (i === 0) { o[who][k] = true; if (down) o[who].duck = true; } return o; };
    let count = 0;
    if (sc.kind === 'fight') {
      const F = await H.fresh(sc.pair, sc.name);
      const c = [H.makeCPU(sc.lv, sc.seed), H.makeCPU(sc.lv, sc.seed + 1)];
      for (let i = 0; i < 60 * 60 * 12 && F.phase !== 'over'; i++) H.tick([c[0](F, F.f[0]), c[1](F, F.f[1])]);
      return { result: F.result && F.result.detail, ticks: H.ticks };
    }
    if (sc.kind === 'moves') {
      for (const x of [0, -3.3, 3.3]) for (const topI of [0, 1]) {
        const M = H.groundMoves(sc.role, sc.pos);
        for (const m of M) {
          if (m.kind === 'defend') continue;
          const outs = m.kind === 'sub' ? ['defend', 'escape', 'tap'] : ['done', 'defend'];
          for (const out of outs) {
            const F = await ground(sc.pos, topI, x, `${sc.name} ${m.kind}:${m.name} ${out} x${x} top${topI}`);
            const who = sc.role === 'top' ? F.ground.top : F.ground.bot, def = 1 - who;
            if (sc.role === 'bot' && m.kind === 'sub') F.f[who].hp = 100;
            if (out === 'tap') F.f[def].hp = 20;
            let started = false;
            for (let i = 0; i < 900; i++) {
              const g = F.ground, A = g && g.act, o = [{}, {}];
              if (!g || F.phase !== 'fight') { run(150); break; }
              if (!A && !started && g.t > 30 && i % 4 === 0) { o[who][m.key] = true; if (m.down) o[who].duck = true; }
              if (A) started = true;
              if (A && A.who === who && out === 'defend' && A.phase === 'set' && A.t === Math.round(A.len * 0.6)) o[def].block = true;
              if (A && A.phase === 'lock') {
                if (i % 9 === 0) o[who][A.key] = true;
                if (out === 'escape' && i % 7 === 0) o[def][H.SUBS[A.sub].esc[A.step][0]] = true;
              }
              if (started && !A && !g.done) { run(120); break; }
              H.tick(o);
            }
            count++;
          }
        }
      }
      return { runs: count, ticks: H.ticks };
    }
    const F0 = await H.fresh([0, 1], sc.name);
    const a = F0.f[0], d = F0.f[1];
    switch (sc.kind) {
      case 'takedown': case 'takedown-wall': {
        for (const p of [[0, 1], [2, 3], [4, 5], [1, 0]]) {
          const F = await H.fresh(p, sc.name + ' ' + p);
          if (sc.kind === 'takedown-wall') { F.f[0].x = 2.4; F.f[1].x = 3.4; } else { F.f[0].x = -0.5; F.f[1].x = 0.5; } H.prev = null;
          run(200, (F, i) => [{ grab: i % 20 === 0, r: i < 30 }, {}]); run(60);
        }
        break;
      }
      case 'pounce': {
        for (const dist of [0.8, 1.2, 1.6]) {
          const F = await H.fresh([0, 1], sc.name + ' d' + dist);
          F.f[0].x = -dist / 2; F.f[1].x = dist / 2; F.setState(F.f[1], 'knockdown'); F.f[1].sf = 10; H.prev = null;
          run(160, (F, i) => [{ grab: i === 4 }, {}]);
        }
        break;
      }
      case 'refstand': { await ground(2, 0); run(520); break; }
      case 'gnp-tko': { const F = await ground(3, 0); F.f[1].hp = 26; run(300, (F, i) => [{ punch: i % 6 === 0 }, {}]); break; }
      case 'round-end-ground': { for (const pos of [0, 2, 4]) { const F = await ground(pos, 0, 0, sc.name + pos); F.time = 0.3; run(400); } break; }
      case 'tap-release': { for (const pos of [0, 3, 4]) { const F = await ground(pos, 0, 0, sc.name + pos); F.f[1].hp = 10; const m = H.groundMoves('top', pos).find((x) => x.kind === 'sub'); run(500, (F, i) => { const o = [{}, {}]; const A = F.ground && F.ground.act; if (i % 5 === 0) o[0][A ? A.key : m.key] = true; if (m.down && !A) o[0].duck = true; return o; }); } break; }
      case 'circle-out': { a.x = -3.3; d.x = -2.3; a.face = 1; d.face = -1; H.prev = null; run(200, (F, i) => [{ circle: i % 40 === 2, l: i % 40 < 4 }, { r: false, l: true }]); break; }
      case 'walk-into': { a.x = -1; d.x = 1; H.prev = null; run(300, () => [{ r: true }, { l: true }]); run(200, (F, i) => [{ r: true, punch: i % 15 === 0 }, { l: true, kick: i % 23 === 0 }]); break; }
      case 'knockdown-wall': { a.x = 2.6; d.x = 3.4; d.hp = 5; H.prev = null; run(400, (F, i) => [{ r: i % 30 < 10, punch: i % 9 === 0 }, {}]); break; }
      case 'ground-cpu': {
        for (const lv of ['easy', 'normal', 'pro']) for (let pos = 0; pos < 5; pos++) {
          sc.pair = [[2, 3], [4, 5], [0, 1]][(pos + lv.length) % 3];
          const F = await ground(pos, pos & 1, 0, `${sc.name} ${lv} pos${pos}`);
          const c = [H.makeCPU(lv, pos + 1), H.makeCPU(lv, pos + 9)];
          run(1200, (F) => [c[0](F, F.f[0]), c[1](F, F.f[1])]);
        }
        break;
      }
    }
    return { ticks: H.ticks };
  }, sc);
  console.log(sc.name.padEnd(28), JSON.stringify(res), ((Date.now() - t0) / 1000).toFixed(0) + 's');
}

const issues = await pg.evaluate(() => Object.entries(window.__G.issues).map(([k, v]) => ({ k, ...v, sc: [...window.__G.scenSet[k]].length })));
issues.sort((a, b) => b.max * Math.log(2 + b.n) - a.max * Math.log(2 + a.n));
const by = {};
for (const it of issues) (by[it.kind] = by[it.kind] || []).push(it);
console.log('\n==== ISSUES ====');
for (const [kind, list] of Object.entries(by)) {
  console.log(`\n## ${kind} (${list.length} kinds, ${list.reduce((s, x) => s + x.n, 0)} ticks)`);
  for (const it of list.slice(0, 40)) console.log(`  ${it.max.toFixed(3)} x${it.n} (${it.sc} scen)  ${it.k.slice(it.kind.length + 3)}  @ ${it.scen}`);
}
if (SHOTS) {
  mkdirSync('/tmp/glitch', { recursive: true });
  let i = 0;
  const KIND = (args.find((a) => a.startsWith('--kind=')) || '').slice(7);
  for (const it of issues.filter((x) => !KIND || x.kind === KIND).slice(0, 6)) {
    await pg.evaluate((snap) => { const T = window.__td, F = T.app.fight; F.applySnapshot(JSON.parse(snap)); for (let k = 0; k < 30; k++) window.__G.measure(F, 1 / 60); T.updateHUD(F, 1 / 60); T.R.render(0.016); }, it.snap);
    await pg.screenshot({ path: `/tmp/glitch/${++i}_${it.kind}.jpg`, quality: 70 });
    console.log('shot', i, it.k);
  }
}
console.log((await pg.evaluate(() => window.__G.dbgs.slice(0, 12))).join('\n'));
console.log('\npage errors:', errs.length ? errs.slice(0, 10).join('\n') : 'none');
await browser.close();
