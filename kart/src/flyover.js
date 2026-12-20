// Hazard flyover: before each round's 3-2-1 the camera starts on that round's hazard and glides
// back to the start line. This file is only the camera path (no three.js), so it can be tested
// in Node. Everyone gets the same path: it depends only on the hazard's position and time.

export const FLY_SECONDS = 2.8; // how long the flyover runs if nobody skips it
export const FLY_MAX_MS = 3000; // hard limit by the real clock, slow frames or not

const ease = (p) => { const x = Math.min(1, Math.max(0, p)); return x * x * x * (x * (x * 6 - 15) + 10); };
const mix = (a, b, e) => a + (b - a) * e;

// p: 0..1 progress. focusZ: where the hazard is. end: the pose to finish on (the chase camera):
// { x, y, z, lx, ly, lz, fov }. side: +1 or -1, which side of the road the camera swings out to.
// Returns the camera position, the point it looks at, and the field of view.
export function flyPose(p, focusZ, end, side = 1, portrait = false) {
  const e = ease(p);
  const ahead = focusZ >= end.z;
  // start between the start line and the hazard, looking straight at the hazard
  const sx = 0, sy = (portrait ? 11 : 8.5) + (ahead ? 0 : 2.5), sz = focusZ + (ahead ? -22 : 46);
  const arc = Math.sin(Math.PI * e);
  const x = mix(sx, end.x, e) + side * arc * (ahead ? 5 : 9);
  const y = mix(sy, end.y, e) + arc * (ahead ? 3.5 : 1.5);
  const z = mix(sz, end.z, e);
  // turn by angle, not by sliding the target: a hazard behind the start line (the lava) needs a
  // half turn, and a sliding target would pass through the camera
  const yaw0 = Math.atan2(0 - sx, focusZ - sz), pitch0 = Math.atan2((ahead ? 1.2 : 3) - sy, Math.abs(focusZ - sz));
  const dx = end.lx - end.x, dy = end.ly - end.y, dz = end.lz - end.z;
  const yaw1 = Math.atan2(dx, dz), pitch1 = Math.atan2(dy, Math.hypot(dx, dz));
  let dyaw = yaw1 - yaw0;
  while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
  while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
  // a half turn can go either way round: pick the way that keeps the road in view while the camera is out to the side
  if (Math.abs(dyaw) > Math.PI - 0.3 && Math.sign(dyaw) !== Math.sign(side)) dyaw += 2 * Math.PI * Math.sign(side);
  const yaw = yaw0 + dyaw * e, pitch = mix(pitch0, pitch1, e);
  const c = Math.cos(pitch);
  return { x, y, z, lx: x + Math.sin(yaw) * c * 20, ly: y + Math.sin(pitch) * 20, lz: z + Math.cos(yaw) * c * 20, fov: mix(portrait ? 78 : 58, end.fov, e) };
}
