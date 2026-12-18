// Compact clip format used by the game (throwdown/src/clips.js decodes it).
// Rotations are local bone quaternions (glTF node space of the UE-style humanoid rig), int16 quantized.
export const BONES = ['pelvis','spine_01','spine_02','spine_03','neck_01','Head','clavicle_l','upperarm_l','lowerarm_l','hand_l','clavicle_r','upperarm_r','lowerarm_r','hand_r','thigh_l','calf_l','foot_l','ball_l','thigh_r','calf_r','foot_r','ball_r'];
export function encodeClip(frames, fps) {
  const nb = BONES.length, q = new Int16Array(frames.length * nb * 4), p = new Int16Array(frames.length * 3);
  frames.forEach((f, i) => {
    f.q.forEach((v, b) => { let s = v[3] < 0 ? -1 : 1; for (let k = 0; k < 4; k++) q[(i * nb + b) * 4 + k] = Math.round(v[k] * s * 32767); });
    for (let k = 0; k < 3; k++) p[i * 3 + k] = Math.round(f.p[k] * 1000); // millimetres (rig units are metres... see note)
  });
  return { ...(fps ? { fps } : {}), n: frames.length, q: Buffer.from(q.buffer).toString('base64'), p: Buffer.from(p.buffer).toString('base64') };
}
