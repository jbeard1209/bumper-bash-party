// Rule test for the hazard flyover camera path. Run: node kart/tests/flyover.test.mjs
import { flyPose, FLY_SECONDS, FLY_MAX_MS } from '../src/flyover.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } };
const end = { x: 1.2, y: 5.4, z: -10.5, lx: 1.6, ly: 1.6, lz: 12, fov: 62 };
const cases = [['barriers ahead', 95], ['snowball far ahead', 290], ['lava behind', -60]];

ok(FLY_SECONDS <= 3 && FLY_MAX_MS <= 3000, 'flyover is never longer than 3 seconds');
for (const [name, fz] of cases) for (const side of [1, -1]) for (const portrait of [false, true]) {
  const tag = `${name} side ${side}${portrait ? ' portrait' : ''}`;
  const a = flyPose(0, fz, end, side, portrait);
  // starts looking straight at the hazard
  const d = [a.lx - a.x, a.ly - a.y, a.lz - a.z], h = [0 - a.x, 1.2 - a.y, fz - a.z];
  const dot = (d[0] * h[0] + d[1] * h[1] + d[2] * h[2]) / (Math.hypot(...d) * Math.hypot(...h));
  ok(dot > 0.99, `${tag}: starts aimed at the hazard (dot ${dot.toFixed(3)})`);
  ok(Math.abs(a.z - fz) < 50, `${tag}: starts close to the hazard`);
  // ends exactly on the chase camera, so the hand-over to the countdown has no jump
  const b = flyPose(1, fz, end, side, portrait);
  const ed = [end.lx - end.x, end.ly - end.y, end.lz - end.z], bd = [b.lx - b.x, b.ly - b.y, b.lz - b.z];
  const edot = (ed[0] * bd[0] + ed[1] * bd[1] + ed[2] * bd[2]) / (Math.hypot(...ed) * Math.hypot(...bd));
  ok(Math.hypot(b.x - end.x, b.y - end.y, b.z - end.z) < 1e-6 && edot > 0.9999 && Math.abs(b.fov - end.fov) < 1e-6, `${tag}: ends on the chase camera`);
  // stays above the road and karts, and moves smoothly (no jump between frames at 30 fps)
  let prev = a, maxTurn = 0;
  const frames = Math.round(FLY_SECONDS * 30);
  for (let i = 1; i <= frames; i++) {
    const q = flyPose(i / frames, fz, end, side, portrait);
    ok(q.y >= 5, `${tag}: camera stays above the karts (y ${q.y.toFixed(2)} at frame ${i})`);
    ok(Math.abs(q.x) <= 10, `${tag}: camera stays over the road area (x ${q.x.toFixed(2)})`);
    const v1 = [prev.lx - prev.x, prev.ly - prev.y, prev.lz - prev.z], v2 = [q.lx - q.x, q.ly - q.y, q.lz - q.z];
    const c = (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (Math.hypot(...v1) * Math.hypot(...v2));
    maxTurn = Math.max(maxTurn, Math.acos(Math.min(1, c)) * 180 / Math.PI);
    prev = q;
  }
  ok(maxTurn < 8, `${tag}: no sudden turn (max ${maxTurn.toFixed(1)} degrees per frame)`);
  ok(Number.isFinite(b.lx + a.lx + a.fov), `${tag}: numbers are finite`);
  // out-of-range progress is clamped
  const lo = flyPose(-1, fz, end, side, portrait), hi = flyPose(5, fz, end, side, portrait);
  ok(lo.z === a.z && hi.z === b.z, `${tag}: progress is clamped`);
}
console.log(fails ? `${fails} check(s) failed` : `flyover path: all checks passed (${cases.length} hazards x 2 sides x 2 screen shapes)`);
process.exit(fails ? 1 : 0);
