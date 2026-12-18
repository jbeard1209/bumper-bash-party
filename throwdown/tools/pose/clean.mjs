// Step 2.5 of the move pipeline: make tracked joint positions physically possible before they
// drive the rig.
//
// Phone pose tracking is good at where the hands, feet, hips and shoulders are, and bad at depth and
// at elbows/knees that face the camera. Taken literally, that noise makes elbows bend backwards,
// arms twist through themselves and wrists snap. So each frame is rebuilt on the game skeleton:
//   - every bone has the rig's exact length (the person's proportions are scaled to the rig);
//   - the torso keeps its lean and turn, with the chest-to-hips twist limited;
//   - each hand goes where the person's hand was relative to their shoulder (this keeps a high guard
//     high and a tight guard tight); the elbow is found by two-bone IK, pointing the way the tracked
//     elbow pointed, but never folded inward across the body;
//   - each foot goes where theirs was relative to the hip; knees always bend forward;
//   - wrists are straight (fists in gloves) and the head stays within a natural range of the chest.
// Then the move is eased in from and out to the fighter's own guard, so moves chain cleanly.
import { THREE } from '../rig.mjs';

const V = (a) => new THREE.Vector3().copy(a);
const mid = (a, b) => V(a).add(b).multiplyScalar(0.5);
const dist = (a, b) => V(a).distanceTo(b);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

// rig dimensions (metres), measured from male.glb's bind pose; the female rig is within a few mm
export const RIG = { upper: 0.251, lower: 0.244, thigh: 0.429, shin: 0.459, hipHalf: 0.1145, shHalf: 0.212, torso: 0.485, hand: 0.09, foot: 0.16 };

function ik(A, T, a, b, poleDir) {
  const d0 = V(T).sub(A); let d = d0.length();
  const dir = d0.normalize(); d = Math.min(Math.max(d, Math.abs(a - b) + 0.02), (a + b) * 0.995);
  const cos = (a * a + d * d - b * b) / (2 * a * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const p = V(poleDir).addScaledVector(dir, -V(poleDir).dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, -1, 0).addScaledVector(dir, dir.y);
  p.normalize();
  const mid = V(A).addScaledVector(dir, a * cos).addScaledVector(p, a * sin);
  const end = V(A).addScaledVector(dir, d);
  return { mid, end };
}

// Keep a fist (knuckle point) out of the body: an elliptical column from the hips to the chest and
// a ball around the head. hipC = hip centre, up = spine direction, shX = toward the fighter's left.
// Gloves sunk in the chest or face are what made them "disappear". Returns a new point.
export const BODY = { hw: 0.2, depth: 0.165, head: 0.115, chest: RIG.torso, neck: 0.2 };
export function keepOut(T, hipC, up, shX) {
  const fwd = V(shX).cross(up).normalize();
  const r = V(T).sub(hipC);
  const h = r.dot(up);
  let x = r.dot(shX), z = r.dot(fwd);
  if (h > -0.05 && h < BODY.chest + 0.04) {
    const e = (x / BODY.hw) ** 2 + (z / BODY.depth) ** 2;
    if (e < 1) {
      // push out mostly forward/back (the way hands come in), not sideways through the arm
      if (Math.abs(z) < 1e-3) z = 1e-3;
      const zs = Math.sign(z) * BODY.depth * Math.sqrt(Math.max(0, 1 - (x / BODY.hw) ** 2));
      if (Math.abs(x) < BODY.hw) z = zs; else { const k = 1 / Math.sqrt(e); x *= k; z *= k; }
    }
  }
  let out = V(hipC).addScaledVector(up, h).addScaledVector(shX, x).addScaledVector(fwd, z);
  const head = V(hipC).addScaledVector(up, BODY.chest + BODY.neck).addScaledVector(fwd, 0.02);
  const d = V(out).sub(head);
  if (d.length() < BODY.head) {
    if (d.lengthSq() < 1e-8) d.copy(fwd);
    // slide forward out of the face rather than straight through
    d.normalize().lerp(fwd, 0.3).normalize();
    out = head.addScaledVector(d, BODY.head);
  }
  return out;
}

// person's proportions over a whole recording (pass all frames of all clips for stable numbers)
export function measure(frames) {
  const arm = [], leg = [], torso = [], sh = [], hip = [];
  for (const L of frames) {
    for (const s of ['l', 'r']) {
      arm.push(dist(L[s + '_shoulder'], L[s + '_elbow']) + dist(L[s + '_elbow'], L[s + '_wrist']));
      leg.push(dist(L[s + '_hip'], L[s + '_knee']) + dist(L[s + '_knee'], L[s + '_ankle']));
    }
    torso.push(dist(mid(L.l_shoulder, L.r_shoulder), mid(L.l_hip, L.r_hip)));
    sh.push(dist(L.l_shoulder, L.r_shoulder) / 2); hip.push(dist(L.l_hip, L.r_hip) / 2);
  }
  const fist = []; for (const L of frames) for (const s of ['l', 'r']) if (L[s + '_hand']) fist.push(dist(L[s + '_wrist'], L[s + '_hand']));
  return { fist: fist.length ? median(fist) : 0.08, arm: median(arm), leg: median(leg), torso: median(torso), shHalf: median(sh), hipHalf: median(hip) };
}

// one frame -> a physically valid frame on the rig's skeleton
export function cleanFrame(L, dims, prev, over = null) {
  const O = {};
  const kArm = (RIG.upper + RIG.lower + RIG.hand) / (dims.arm + (dims.fist || 0.08)), kLeg = (RIG.thigh + RIG.shin) / dims.leg, kTorso = RIG.torso / dims.torso;
  const hipC = mid(L.l_hip, L.r_hip);
  // hip line (horizontal-ish) and torso up
  const hipX = V(L.l_hip).sub(L.r_hip).normalize();
  let up = mid(L.l_shoulder, L.r_shoulder).sub(hipC).normalize();
  let shX = V(L.l_shoulder).sub(L.r_shoulder); shX.addScaledVector(up, -shX.dot(up)).normalize();
  // limit chest-vs-hips twist to 65 degrees (around the torso axis)
  const hx = V(hipX).addScaledVector(up, -hipX.dot(up)).normalize();
  const tw = Math.atan2(new THREE.Vector3().crossVectors(hx, shX).dot(up), hx.dot(shX)), maxTw = 1.13;
  if (Math.abs(tw) > maxTw) shX = V(hx).applyAxisAngle(up, Math.sign(tw) * maxTw);
  O.l_hip = V(hipC).addScaledVector(hipX, RIG.hipHalf); O.r_hip = V(hipC).addScaledVector(hipX, -RIG.hipHalf);
  const chest = V(hipC).addScaledVector(up, RIG.torso);
  O.l_shoulder = V(chest).addScaledVector(shX, RIG.shHalf); O.r_shoulder = V(chest).addScaledVector(shX, -RIG.shHalf);
  // head: keep the tracked face direction relative to the chest (the retargeter limits its range)
  const chestD = mid(L.l_shoulder, L.r_shoulder);
  for (const k of ['nose', 'l_ear', 'r_ear']) if (L[k]) O[k] = V(chest).add(V(L[k]).sub(chestD).multiplyScalar(kTorso));
  // arms
  for (const s of ['l', 'r']) {
    const sh = O[s + '_shoulder'], shD = L[s + '_shoulder'];
    // hand target relative to the chest centre (tracked shoulders sit narrower than the rig's, so
    // measuring from the shoulder would push a tight guard out wide)
    // aim the fist (knuckles), not the wrist: the forearm + fist act as one straight segment
    const fistD = L[s + '_hand'] || L[s + '_wrist'];
    // never inside the chest or the head
    const T = keepOut(over && over[s] ? V(over[s]) : V(chest).add(V(fistD).sub(chestD).multiplyScalar(kArm)), hipC, up, shX);
    const outward = V(shX).multiplyScalar(s === 'l' ? 1 : -1);
    // elbow direction from the tracked elbow, relative to the shoulder->wrist line
    const axis = V(L[s + '_wrist']).sub(shD).normalize();
    let pole = V(L[s + '_elbow']).sub(V(shD).add(L[s + '_wrist']).multiplyScalar(0.5));
    pole.addScaledVector(axis, -pole.dot(axis));
    if (pole.lengthSq() < 1e-6) pole = V(outward).sub(up);
    pole.normalize();
    // elbows don't fold in across the body: keep the elbow on the outside or below
    const down = V(up).negate();
    const o = pole.dot(outward);
    if (o < -0.15) { pole.addScaledVector(outward, -0.15 - o).normalize(); }
    // and not pointing up-and-in behind the head
    if (pole.dot(up) > 0.75 && pole.dot(outward) < 0.3) pole.addScaledVector(down, 0.4).normalize();
    // continuity: a straight-ish arm has an unreliable elbow direction, so lean on the last frame
    if (prev && prev[s + '_pole']) {
      const straight = V(T).sub(sh).length() / (RIG.upper + RIG.lower + RIG.hand);
      const keep = THREE.MathUtils.clamp((straight - 0.8) / 0.18, 0, 0.85);
      pole.lerp(prev[s + '_pole'], keep).normalize();
    }
    const { mid: el, end: fist } = ik(sh, T, RIG.upper, RIG.lower + RIG.hand, pole);
    const fdir = V(fist).sub(el).normalize();
    O[s + '_elbow'] = el; O[s + '_wrist'] = V(el).addScaledVector(fdir, RIG.lower);
    O[s + '_hand'] = fist; // straight wrist
    O[s + '_pole'] = pole;
  }
  // legs
  const fwd = V(hipX).cross(new THREE.Vector3(0, 1, 0)).normalize(); // +Z when hips are square
  for (const s of ['l', 'r']) {
    const hp = O[s + '_hip'], hpD = L[s + '_hip'];
    const T = V(hp).add(V(L[s + '_ankle']).sub(hpD).multiplyScalar(kLeg));
    const axis = V(L[s + '_ankle']).sub(hpD).normalize();
    let pole = V(L[s + '_knee']).sub(V(hpD).add(L[s + '_ankle']).multiplyScalar(0.5));
    pole.addScaledVector(axis, -pole.dot(axis));
    if (pole.lengthSq() < 1e-6) pole = V(fwd);
    pole.normalize();
    // knees bend forward (a little out is fine, never backwards or across)
    const legOut = V(hipX).multiplyScalar(s === 'l' ? 1 : -1);
    if (pole.dot(fwd) < 0.25) pole.addScaledVector(fwd, 0.25 - pole.dot(fwd)).normalize();
    if (pole.dot(legOut) < -0.35) pole.addScaledVector(legOut, -0.35 - pole.dot(legOut)).normalize();
    if (prev && prev[s + '_kpole']) {
      const straight = V(T).sub(hp).length() / (RIG.thigh + RIG.shin);
      pole.lerp(prev[s + '_kpole'], THREE.MathUtils.clamp((straight - 0.85) / 0.13, 0, 0.85)).normalize();
    }
    const { mid: kn, end: an } = ik(hp, T, RIG.thigh, RIG.shin, pole);
    O[s + '_knee'] = kn; O[s + '_ankle'] = an; O[s + '_kpole'] = pole;
    // foot: tracked heading, pitch limited (flat on the floor unless kicking)
    let toe = L[s + '_toe'] ? V(L[s + '_toe']).sub(L[s + '_ankle']) : V(fwd);
    toe.normalize();
    const shinDir = V(an).sub(kn).normalize();
    // the foot can't point back up the shin (ankle range): keep it at least ~35 degrees off the shin line
    if (toe.dot(shinDir.clone().negate()) > 0.8) toe.addScaledVector(shinDir, 0.6).normalize();
    O[s + '_toe'] = V(an).addScaledVector(toe, RIG.foot);
  }
  return O;
}

// Rebuild every frame, smooth a little more, and ease the first/last frames to/from the guard pose.
export function cleanClip(frames, dims, { guard = null, easeIn = 0.12, easeOut = 0.15, fps = 30, loop = false, strike = null } = {}) {
  let prev = null;
  let out = frames.map((L) => (prev = cleanFrame(L, dims, prev)));
  // Phone tracking squashes depth, so a punch thrown toward the camera comes out short. Stretch the
  // striking fist's path (from where it started) so it lands at near full extension on impact.
  if (strike && strike.side && strike.impact != null) {
    const sd = strike.side, k = Math.min(out.length - 1, Math.max(0, strike.impact)), full = RIG.upper + RIG.lower + RIG.hand;
    const H0 = V(out[0][sd + '_hand']), Pk = out[k][sd + '_hand'], Sk = out[k][sd + '_shoulder'];
    // a rising punch (hook or uppercut that climbs from the guard) keeps its recorded height: only the
    // squashed depth is stretched, otherwise the fist would be flung up over the head
    const D0 = V(Pk).sub(H0), steep = strike.keepHeight || Math.abs(D0.y) > Math.hypot(D0.x, D0.z);
    const grow = (P, sc) => { const d = V(P).sub(H0); if (steep) { d.x *= sc; d.z *= sc; } else d.multiplyScalar(sc); return V(H0).add(d); };
    const reachAt = (sc) => grow(Pk, sc).distanceTo(Sk);
    const want = full * (strike.reach || 0.95);
    if (reachAt(1) < want) {
      let lo = 1, hi = 3; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; if (reachAt(m) < want) lo = m; else hi = m; }
      const sk = lo, n = out.length;
      const w = (i) => { const t = i <= k ? i / Math.max(1, k) : (n - 1 - i) / Math.max(1, n - 1 - k); return t <= 0 ? 0 : t * t * (3 - 2 * t); };
      prev = null;
      out = frames.map((L, i) => { const P = out[i][sd + '_hand']; const tgt = grow(P, 1 + (sk - 1) * w(i)); return (prev = cleanFrame(L, dims, prev, { [sd]: tgt })); });
    }
  }
  // short gaussian on the rebuilt joints (sigma ~1 frame at 30 fps)
  const keys = Object.keys(out[0]).filter((k) => !k.endsWith('pole'));
  const sig = Math.max(0.6, fps / 30), R = Math.ceil(sig * 2.5);
  const sm = out.map((_, i) => {
    const o = {};
    for (const k of keys) {
      const acc = new THREE.Vector3(); let w = 0;
      for (let j = -R; j <= R; j++) {
        const f = out[loop ? (i + j + out.length) % out.length : Math.min(out.length - 1, Math.max(0, i + j))];
        const g = Math.exp(-(j * j) / (2 * sig * sig)); acc.addScaledVector(f[k], g); w += g;
      }
      o[k] = acc.multiplyScalar(1 / w);
    }
    return o;
  });
  if (guard && !loop) {
    const nIn = Math.round(easeIn * fps), nOut = Math.round(easeOut * fps);
    const ease = (t) => t * t * (3 - 2 * t);
    const blendTo = (f, g, t) => { const o = {}; for (const k of keys) o[k] = V(f[k]).lerp(g[k] || f[k], t); return o; };
    for (let i = 0; i < nIn && i < sm.length; i++) sm[i] = blendTo(sm[i], guard, 1 - ease(i / nIn));
    for (let i = 0; i < nOut && i < sm.length; i++) { const j = sm.length - 1 - i; sm[j] = blendTo(sm[j], guard, 1 - ease(i / nOut)); }
  }
  return sm;
}
