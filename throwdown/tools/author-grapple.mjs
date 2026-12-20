// Two-body ground clips: every submission (both fighters, set up -> locked in -> squeeze -> tap),
// and the back-control position. Each pair is keyframed in one shared frame so the bodies fit
// together: W = the fighter underneath's own frame (their hips at the origin, lying with the head
// toward -Z, the fighter on top kneeling at +Z = d, facing them). Targets for the fighter on top are
// written in W with tw() and turned into that fighter's own frame here.
//   node throwdown/tools/author-grapple.mjs           -> assets/clips-grapple.json
//   node throwdown/tools/author-grapple.mjs --probe armbar_b0   (prints joints in W, to check contacts)
import fs from 'node:fs';
import { THREE, loadRig } from './rig.mjs';
import { makeRetargeter } from './retarget.mjs';
import { encodeClip, BONES } from './clipformat.mjs';
import { landmarks, lerpP, with_, STANCE, BOTTOM, TOP, GUARD, FLAT, HALF, SIDE, MOUNT } from './author.mjs';

const here = new URL('.', import.meta.url).pathname;
const hinges = JSON.parse(fs.readFileSync(here + 'hinges.json'));
const FPS = 30, LEN = 1.6; // every pair clip is LEN seconds; the game plays it by progress, not by time
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const GO = [-0.15, -0.06, 0.12, 0.36, 0.04]; // where the fighter on top kneels in each position (see fighter.js)
const D0 = GO.map((g) => 0.4 - g);           // -> distance between the two roots
// a point written in W, for the fighter on top (converted per key with that key's distance)
const tw = (x, y, z) => ({ w: [x, y, z] });
const toTop = (o, d) => { const r = {}; for (const [k, val] of Object.entries(o)) r[k] = val && val.w ? v(-val.w[0], val.w[1], d - val.w[2]) : val; return r; };
// side control: the one on top kneels beside the chest, across the body (their root at SIDE_AT in W, facing +X)
export const SIDE_AT = [-0.46, -0.3];
const toSide = (o) => { const r = {}; for (const [k, val] of Object.entries(o)) r[k] = val && val.w ? v(-(val.w[2] - SIDE_AT[1]), val.w[1], val.w[0] - SIDE_AT[0]) : val; return r; };
const topConv = (o, d) => d === 'side' ? toSide(o) : toTop(o, d);
// the fighter underneath in back control faces away (both face -Z in W): their own frame is W turned round
const bw = (x, y, z) => ({ w: [x, y, z] });
const toFlip = (o) => { const r = {}; for (const [k, val] of Object.entries(o)) r[k] = val && val.w ? v(-val.w[0], val.w[1], -val.w[2]) : val; return r; };

// seated, facing away from the one behind (back control, underneath)
const SEATB = with_(BOTTOM, { crouch: 0.8, lean: -0.22, side: 0, headPitch: 0.15, hipYaw: 0, shYaw: 0, headYaw: 0,
  la: v(0.18, 0.07, 0.72), ra: v(-0.18, 0.07, 0.7), lkPole: v(0.3, 1, 0.3), rkPole: v(-0.3, 1, 0.3), lToe: v(0, 0.6, 1), rToe: v(0, 0.6, 1),
  lw: v(0.2, 0.45, 0.2), rw: v(-0.2, 0.45, 0.2), lPole: v(1, -0.5, 0), rPole: v(-1, -0.5, 0) });
// seated behind them, chest to their back, legs round the waist (hooks in)
const SEATT = with_(TOP, { crouch: 0.76, lean: 0.12, side: 0, headPitch: 0.1, hipYaw: 0, shYaw: 0, headYaw: 0.25, pz: 0,
  lkPole: v(0.8, 1, 0.2), rkPole: v(-0.8, 1, 0.2), lToe: v(0, 0.3, 1), rToe: v(0, 0.3, 1),
  lPole: v(0.8, -0.4, -0.2), rPole: v(-0.8, -0.4, -0.2) });

// Pairs. pos: the position (0 guard .. 4 back). atk: who attacks ('top' / 'bot'). d: distance between
// roots once it's locked. keys for each body: mid (setting it up), lock (locked in), deep (fully
// cranked), tap (the hand that taps, raised: the defender only). Missing keys repeat the previous one.
const P = {};
// ---- underneath, from full guard
P.armbar_b0 = { pos: 0, atk: 'bot', d: 0.44, tap: 'top:l',
  bot: {
    mid: with_(GUARD, { crouch: 0.78, side: 0.2, la: v(0.24, 0.72, 0.4), ra: v(-0.22, 0.55, 0.52), lw: v(0.12, 0.5, -0.16), rw: v(0.0, 0.5, -0.18), lPole: v(1, -0.3, 0), rPole: v(-1, -0.3, 0) }),
    lock: with_(GUARD, { crouch: 0.8, lean: -1.48, side: 0.28, la: v(0.3, 0.86, 0.22), ra: v(-0.32, 0.8, 0.3), lkPole: v(0.5, 1, -0.3), rkPole: v(-0.5, 1, -0.3), lToe: v(0, 1, 0.2), rToe: v(0, 1, 0.2), lw: v(0.12, 0.46, -0.12), rw: v(0.02, 0.48, -0.14), lPole: v(1, -0.2, -0.3), rPole: v(-0.2, -0.2, -1) }),
    deep: with_(GUARD, { crouch: 0.76, lean: -1.52, side: 0.32, la: v(0.32, 0.9, 0.12), ra: v(-0.34, 0.82, 0.2), lkPole: v(0.5, 1, -0.4), rkPole: v(-0.5, 1, -0.4), lToe: v(0, 1, 0.2), rToe: v(0, 1, 0.2), lw: v(0.12, 0.44, -0.2), rw: v(0.02, 0.46, -0.22), lPole: v(1, -0.2, -0.3), rPole: v(-0.2, -0.2, -1) }),
  },
  top: {
    mid: with_(TOP, { lean: 0.75, crouch: 0.46, headPitch: 0.5, rw: tw(0.08, 0.5, -0.1), lw: tw(-0.35, 0.3, 0.05) }),
    lock: with_(TOP, { lean: 0.62, crouch: 0.4, side: -0.15, headPitch: 0.2, headYaw: 0.4, rw: tw(0.06, 0.5, -0.12), rPole: v(-0.3, -1, 0), lw: tw(-0.42, 0.25, 0.15), lPole: v(0.9, -0.3, 0) }),
    deep: with_(TOP, { lean: 0.45, crouch: 0.36, side: -0.25, headPitch: -0.1, headYaw: 0.6, rw: tw(0.06, 0.48, -0.2), rPole: v(-0.3, -1, 0), lw: tw(-0.45, 0.35, 0.2), lPole: v(0.9, -0.3, 0) }),
    tap: { lw: tw(-0.3, 0.6, 0.0) },
  } };
P.triangle_b0 = { pos: 0, atk: 'bot', d: 0.36, tap: 'top:l',
  bot: {
    mid: with_(GUARD, { crouch: 0.78, la: v(0.1, 0.7, 0.42), ra: v(-0.3, 0.6, 0.45), lw: v(0.2, 0.62, -0.1), rw: v(-0.05, 0.66, -0.05) }),
    lock: with_(GUARD, { crouch: 0.8, lean: -1.42, side: -0.15, la: v(-0.3, 0.85, 0.1), ra: v(0.2, 0.75, 0.22), lkPole: v(1, 1, 0), rkPole: v(-0.6, 1, 0.3), lToe: v(-1, 0.3, 0), rToe: v(1, 0.5, 0), lw: v(0.22, 0.7, 0.0), rw: v(-0.18, 0.75, -0.02), lPole: v(1, 0, 0), rPole: v(-1, 0, 0) }),
    deep: with_(GUARD, { crouch: 0.78, lean: -1.48, side: -0.2, la: v(-0.32, 0.8, 0.0), ra: v(0.22, 0.72, 0.1), lkPole: v(1, 1, 0), rkPole: v(-0.6, 1, 0.3), lToe: v(-1, 0.3, 0), rToe: v(1, 0.5, 0), lw: v(0.2, 0.75, -0.02), rw: v(-0.16, 0.8, -0.04), lPole: v(1, 0, 0), rPole: v(-1, 0, 0) }),
  },
  top: {
    mid: with_(TOP, { lean: 0.8, crouch: 0.46, headPitch: 0.6, lw: tw(-0.22, 0.32, -0.15), rw: tw(0.2, 0.32, -0.2) }),
    lock: with_(TOP, { lean: 0.95, crouch: 0.48, headPitch: 0.9, headYaw: -0.3, side: 0.1, lw: tw(-0.3, 0.2, 0.0), rw: tw(0.12, 0.62, -0.05), rPole: v(-0.6, 0.2, -0.6) }),
    deep: with_(TOP, { lean: 1.05, crouch: 0.52, headPitch: 1.0, headYaw: -0.4, side: 0.15, lw: tw(-0.32, 0.18, 0.05), rw: tw(0.12, 0.65, -0.05), rPole: v(-0.6, 0.2, -0.6) }),
    tap: { lw: tw(-0.3, 0.5, 0.2) },
  } };
P.guillotine_b0 = { pos: 0, atk: 'bot', d: 0.28, tap: 'top:l',
  bot: {
    mid: with_(GUARD, { crouch: 0.78, lw: v(0.2, 0.62, -0.05), rw: v(-0.1, 0.68, -0.1) }),
    lock: with_(GUARD, { crouch: 0.76, lean: -1.25, headPitch: -0.9, la: v(0.12, 0.42, 0.62), ra: v(-0.12, 0.4, 0.64), lw: v(0.02, 0.48, -0.12), rw: v(-0.06, 0.52, -0.08), lPole: v(1, 0.4, 0.3), rPole: v(-1, 0.4, 0.3) }),
    deep: with_(GUARD, { crouch: 0.74, lean: -1.15, headPitch: -0.8, la: v(0.1, 0.45, 0.66), ra: v(-0.1, 0.43, 0.68), lw: v(0.0, 0.5, -0.06), rw: v(-0.06, 0.54, -0.02), lPole: v(1, 0.4, 0.3), rPole: v(-1, 0.4, 0.3) }),
  },
  top: {
    mid: with_(TOP, { lean: 1.0, crouch: 0.5, headPitch: 0.9, lw: tw(-0.3, 0.2, -0.2), rw: tw(0.3, 0.2, -0.2) }),
    lock: with_(TOP, { lean: 1.25, crouch: 0.55, headPitch: 1.1, lw: tw(-0.32, 0.12, -0.25), rw: tw(0.08, 0.42, -0.35), rPole: v(-0.7, 0.3, 0) }),
    deep: with_(TOP, { lean: 1.3, crouch: 0.58, headPitch: 1.2, lw: tw(-0.34, 0.12, -0.3), rw: tw(0.1, 0.44, -0.4), rPole: v(-0.7, 0.3, 0) }),
    tap: { lw: tw(-0.36, 0.42, -0.2) },
  } };
P.kimura_b0 = { pos: 0, atk: 'bot', d: 0.38, tap: 'top:l',
  bot: {
    mid: with_(GUARD, { crouch: 0.78, lean: -1.2, side: 0.2, lw: v(0.26, 0.5, 0.1), rw: v(0.1, 0.6, 0.05) }),
    lock: with_(GUARD, { crouch: 0.76, lean: -0.95, side: 0.35, headPitch: -0.6, la: v(0.1, 0.42, 0.6), ra: v(-0.3, 0.3, 0.5), lw: v(0.3, 0.52, 0.18), rw: v(0.22, 0.62, 0.12), lPole: v(1, -0.5, 0), rPole: v(0.2, 1, -0.3) }),
    deep: with_(GUARD, { crouch: 0.76, lean: -1.0, side: 0.42, headPitch: -0.6, la: v(0.1, 0.42, 0.6), ra: v(-0.3, 0.3, 0.5), lw: v(0.34, 0.6, 0.26), rw: v(0.26, 0.7, 0.2), lPole: v(1, -0.5, 0), rPole: v(0.2, 1, -0.3) }),
  },
  top: {
    mid: with_(TOP, { lean: 0.8, crouch: 0.48, rw: tw(0.28, 0.45, 0.1), lw: tw(-0.3, 0.1, -0.05) }),
    lock: with_(TOP, { lean: 0.95, crouch: 0.5, side: -0.25, headYaw: -0.4, rw: tw(0.32, 0.55, 0.22), rPole: v(-0.5, 1, -0.6), lw: tw(-0.3, 0.05, -0.1), lPole: v(0.8, 0.2, 0) }),
    deep: with_(TOP, { lean: 1.0, crouch: 0.52, side: -0.35, headYaw: -0.5, rw: tw(0.34, 0.66, 0.3), rPole: v(-0.5, 1, -0.6), lw: tw(-0.32, 0.05, -0.12), lPole: v(0.8, 0.2, 0) }),
    tap: { lw: tw(-0.36, 0.3, -0.1) },
  } };
// ---- underneath, from half guard
P.kimura_b1 = { ...P.kimura_b0, pos: 1, d: 0.44,
  bot: { ...P.kimura_b0.bot, mid: with_(HALF, { side: -0.2, lw: v(0.18, 0.58, -0.05), rw: v(-0.05, 0.62, -0.08) }),
    lock: with_(P.kimura_b0.bot.lock, { la: v(0.12, 0.34, 0.6), ra: v(-0.24, 0.07, 0.42), lkPole: v(1, 0.6, 0.2) }), deep: with_(P.kimura_b0.bot.deep, { la: v(0.12, 0.34, 0.6), ra: v(-0.24, 0.07, 0.42), lkPole: v(1, 0.6, 0.2) }) } };
P.heelHook_b1 = { pos: 1, atk: 'bot', d: 0.5, tap: 'top:l',
  bot: {
    mid: with_(HALF, { crouch: 0.78, lean: -1.2, lw: v(0.14, 0.4, 0.3), rw: v(-0.1, 0.4, 0.3) }),
    lock: with_(BOTTOM, { crouch: 0.78, lean: -0.95, headPitch: -0.6, side: 0.15, la: v(0.35, 0.3, 0.5), ra: v(-0.05, 0.35, 0.62), lkPole: v(1, 1, 0), rkPole: v(-0.3, 1, 0.2), lw: v(0.12, 0.52, 0.36), rw: v(-0.08, 0.48, 0.38), lPole: v(1, -0.3, 0.2), rPole: v(-1, -0.3, 0.2) }),
    deep: with_(BOTTOM, { crouch: 0.78, lean: -1.05, headPitch: -0.6, side: 0.2, hipYaw: -0.2, la: v(0.36, 0.3, 0.46), ra: v(-0.04, 0.35, 0.58), lkPole: v(1, 1, 0), rkPole: v(-0.3, 1, 0.2), lw: v(0.16, 0.5, 0.28), rw: v(-0.02, 0.46, 0.3), lPole: v(1, -0.3, 0.2), rPole: v(-1, -0.3, 0.2) }),
  },
  top: {
    mid: with_(TOP, { lean: 0.4, crouch: 0.5, lw: tw(-0.25, 0.35, 0.2), rw: tw(0.25, 0.35, 0.2) }),
    lock: with_(TOP, { crouch: 0.7, lean: -0.55, headPitch: -0.4, la: tw(0.1, 0.45, 0.38), ra: tw(-0.3, 0.08, 0.15), lkPole: v(0, 1, 0.5), rkPole: v(0, 1, 1), lw: tw(-0.4, 0.15, 0.9), rw: tw(0.35, 0.15, 0.9), lPole: v(1, -0.5, 0), rPole: v(-1, -0.5, 0) }),
    deep: with_(TOP, { crouch: 0.74, lean: -0.75, headPitch: -0.6, side: 0.2, la: tw(0.08, 0.45, 0.34), ra: tw(-0.3, 0.08, 0.15), lkPole: v(0, 1, 0.5), rkPole: v(0, 1, 1), lw: tw(-0.45, 0.15, 0.9), rw: tw(0.3, 0.3, 0.8), lPole: v(1, -0.5, 0), rPole: v(-1, -0.5, 0) }),
    tap: { lw: tw(-0.45, 0.45, 0.85) },
  } };
// ---- on top, in their guard: drop back for an ankle lock
P.ankleLock_t0 = { pos: 0, atk: 'top', d: 0.75, tap: 'bot:r',
  top: {
    mid: with_(TOP, { lean: 0.1, crouch: 0.5, lw: tw(0.08, 0.42, 0.56), rw: tw(-0.06, 0.42, 0.6) }),
    lock: with_(TOP, { crouch: 0.76, lean: -0.95, headPitch: -0.5, la: tw(0.3, 0.3, 0.35), ra: tw(-0.25, 0.2, 0.3), lkPole: v(1, 1, 0.3), rkPole: v(-1, 1, 0.3), lw: tw(0.1, 0.45, 0.7), rw: tw(-0.0, 0.5, 0.66), lPole: v(1, -0.6, 0), rPole: v(-1, -0.6, 0) }),
    deep: with_(TOP, { crouch: 0.78, lean: -1.15, headPitch: -0.7, side: -0.15, la: tw(0.32, 0.3, 0.32), ra: tw(-0.25, 0.2, 0.3), lkPole: v(1, 1, 0.3), rkPole: v(-1, 1, 0.3), lw: tw(0.1, 0.48, 0.74), rw: tw(0.0, 0.52, 0.7), lPole: v(1, -0.6, 0), rPole: v(-1, -0.6, 0) }),
  },
  bot: {
    mid: with_(GUARD, { la: v(0.12, 0.42, 0.6), ra: v(-0.2, 0.2, 0.5) }),
    lock: with_(BOTTOM, { crouch: 0.78, lean: -1.1, headPitch: -0.9, la: v(0.1, 0.5, 0.72), lkPole: v(0.2, 1, 0), lToe: v(0, 1, 0.2), ra: v(-0.3, 0.07, 0.4), lw: v(0.3, 0.3, 0.1), rw: v(-0.3, 0.3, 0.1) }),
    deep: with_(BOTTOM, { crouch: 0.78, lean: -1.25, headPitch: -1.0, la: v(0.1, 0.55, 0.74), lkPole: v(0.2, 1, 0), lToe: v(0, 1, 0.2), ra: v(-0.3, 0.07, 0.4), lw: v(0.32, 0.28, 0.0), rw: v(-0.32, 0.28, 0.0) }),
    tap: { rw: v(-0.42, 0.45, 0.1) },
  } };
// ---- on top, half guard
P.kimura_t1 = { pos: 1, atk: 'top', d: 0.36, tap: 'bot:l',
  top: {
    mid: with_(TOP, { lean: 0.8, crouch: 0.48, lw: tw(-0.3, 0.3, -0.3), rw: tw(-0.25, 0.4, -0.1) }),
    lock: with_(TOP, { lean: 0.85, crouch: 0.5, side: 0.2, headYaw: 0.5, lw: tw(-0.35, 0.32, -0.25), rw: tw(-0.3, 0.42, -0.05), lPole: v(0.8, 0.6, 0), rPole: v(-0.3, 1, 0.3) }),
    deep: with_(TOP, { lean: 0.8, crouch: 0.5, side: 0.28, headYaw: 0.6, lw: tw(-0.35, 0.45, -0.3), rw: tw(-0.32, 0.55, -0.12), lPole: v(0.8, 0.6, 0), rPole: v(-0.3, 1, 0.3) }),
  },
  bot: {
    mid: with_(HALF, { rw: v(-0.3, 0.3, -0.2) }),
    lock: with_(HALF, { side: 0.2, rw: v(-0.36, 0.38, -0.15), rPole: v(0, 1, 0.5), lw: v(0.2, 0.5, -0.2) }),
    deep: with_(HALF, { side: 0.28, rw: v(-0.36, 0.5, -0.22), rPole: v(0, 1, 0.5), lw: v(0.22, 0.48, -0.2) }),
    tap: { lw: v(0.4, 0.5, -0.1) },
  } };
P.armTriangle_t1 = { pos: 1, atk: 'top', d: 0.24, tap: 'bot:l',
  top: {
    mid: with_(SIDE, { lean: 1.0, crouch: 0.52, lw: tw(-0.2, 0.25, -0.6), rw: tw(0.15, 0.3, -0.5) }),
    lock: with_(SIDE, { lean: 1.15, crouch: 0.55, headPitch: 1.0, headYaw: -0.4, lw: tw(-0.18, 0.18, -0.72), rw: tw(0.2, 0.25, -0.62), lPole: v(0.9, 0.3, 0), rPole: v(-0.9, 0.3, 0) }),
    deep: with_(SIDE, { lean: 1.2, crouch: 0.57, headPitch: 1.1, headYaw: -0.5, side: 0.12, lw: tw(-0.16, 0.18, -0.74), rw: tw(0.18, 0.26, -0.66), lPole: v(0.9, 0.3, 0), rPole: v(-0.9, 0.3, 0) }),
  },
  bot: {
    mid: with_(HALF, { rw: v(-0.15, 0.7, -0.4) }),
    lock: with_(HALF, { headYaw: 0.5, rw: v(0.15, 0.5, -0.62), rPole: v(-0.3, 1, 0), lw: v(0.32, 0.35, -0.2) }),
    deep: with_(HALF, { headYaw: 0.6, rw: v(0.18, 0.5, -0.66), rPole: v(-0.3, 1, 0), lw: v(0.32, 0.3, -0.2) }),
    tap: { lw: v(0.42, 0.55, -0.15) },
  } };
// ---- on top, side control
P.americana_t2 = { pos: 2, atk: 'top', d: 0.3, tap: 'bot:r',
  top: {
    mid: with_(SIDE, { lw: tw(0.3, 0.2, -0.55), rw: tw(0.25, 0.25, -0.35) }),
    lock: with_(SIDE, { lean: 1.0, side: -0.15, headYaw: 0.3, lw: tw(0.38, 0.16, -0.62), rw: tw(0.3, 0.24, -0.4), lPole: v(0.6, 1, 0), rPole: v(-0.3, 1, 0.3) }),
    deep: with_(SIDE, { lean: 1.05, side: -0.22, headYaw: 0.4, lw: tw(0.38, 0.12, -0.66), rw: tw(0.3, 0.28, -0.46), lPole: v(0.6, 1, 0), rPole: v(-0.3, 1, 0.3) }),
  },
  bot: {
    mid: with_(FLAT, { lw: v(0.35, 0.3, -0.5) }),
    lock: with_(FLAT, { headYaw: -0.3, lw: v(0.38, 0.1, -0.65), lPole: v(1, 0.3, 0.2) }),
    deep: with_(FLAT, { headYaw: -0.4, side: 0.08, lw: v(0.38, 0.08, -0.7), lPole: v(1, 0.5, 0.4) }),
    tap: { rw: v(-0.38, 0.45, -0.2) },
  } };
P.kimura_t2 = { pos: 2, atk: 'top', d: 0.3, tap: 'bot:r',
  top: {
    mid: with_(SIDE, { lw: tw(0.3, 0.3, -0.25), rw: tw(0.28, 0.3, -0.1) }),
    lock: with_(SIDE, { lean: 0.8, crouch: 0.46, headYaw: 0.4, lw: tw(0.34, 0.36, -0.15), rw: tw(0.3, 0.44, 0.02), lPole: v(0.6, 1, 0.3), rPole: v(-0.3, 1, 0.5) }),
    deep: with_(SIDE, { lean: 0.75, crouch: 0.44, headYaw: 0.5, side: -0.1, lw: tw(0.36, 0.48, -0.18), rw: tw(0.32, 0.56, -0.02), lPole: v(0.6, 1, 0.3), rPole: v(-0.3, 1, 0.5) }),
  },
  bot: {
    mid: with_(FLAT, { lw: v(0.3, 0.32, -0.25) }),
    lock: with_(FLAT, { side: -0.15, lw: v(0.36, 0.4, -0.12), lPole: v(0.8, 1, 0.3) }),
    deep: with_(FLAT, { side: -0.22, lw: v(0.38, 0.5, -0.15), lPole: v(0.8, 1, 0.3) }),
    tap: { rw: v(-0.38, 0.45, -0.2) },
  } };
// ---- on top, mount
P.armbar_t3 = { pos: 3, atk: 'top', d: 0.12, tap: 'bot:l',
  top: {
    mid: with_(MOUNT, { lean: 0.35, lw: tw(-0.1, 0.5, -0.45), rw: tw(0.05, 0.55, -0.4) }),
    lock: with_(TOP, { crouch: 0.78, lean: -1.25, headPitch: -0.7, pz: -0.05, la: tw(-0.2, 0.42, -0.62), ra: tw(0.4, 0.1, -0.25), lkPole: v(0.3, 1, 0.2), rkPole: v(-0.6, 1, 0.3), lw: tw(0.25, 0.48, -0.35), rw: tw(0.18, 0.5, -0.38), lPole: v(1, -0.3, 0), rPole: v(-1, -0.3, 0) }),
    deep: with_(TOP, { crouch: 0.8, lean: -1.4, headPitch: -0.8, pz: -0.05, side: 0.1, la: tw(-0.2, 0.42, -0.6), ra: tw(0.4, 0.1, -0.25), lkPole: v(0.3, 1, 0.2), rkPole: v(-0.6, 1, 0.3), lw: tw(0.28, 0.46, -0.3), rw: tw(0.2, 0.48, -0.33), lPole: v(1, -0.3, 0), rPole: v(-1, -0.3, 0) }),
  },
  bot: {
    mid: with_(FLAT, { rw: v(-0.2, 0.7, -0.35) }),
    lock: with_(FLAT, { side: 0.25, rw: v(0.22, 0.72, -0.3), rPole: v(0, -0.3, 1), lw: v(0.3, 0.2, -0.3) }),
    deep: with_(FLAT, { side: 0.3, rw: v(0.26, 0.76, -0.25), rPole: v(0, -0.3, 1), lw: v(0.32, 0.2, -0.3) }),
    tap: { lw: v(0.45, 0.5, -0.2) },
  } };
P.armTriangle_t3 = { ...P.armTriangle_t1, pos: 3, d: 0.16, bot: { mid: with_(FLAT, { rw: v(-0.15, 0.7, -0.4) }), lock: with_(FLAT, P.armTriangle_t1.bot.lock), deep: with_(FLAT, P.armTriangle_t1.bot.deep), tap: P.armTriangle_t1.bot.tap } };
P.americana_t3 = { pos: 3, atk: 'top', d: 0.1, tap: 'bot:r',
  top: {
    mid: with_(MOUNT, { lean: 0.6, lw: tw(0.35, 0.2, -0.55), rw: tw(0.25, 0.25, -0.35) }),
    lock: with_(MOUNT, { lean: 0.85, crouch: 0.55, headPitch: 0.6, headYaw: 0.3, lw: tw(0.38, 0.14, -0.62), rw: tw(0.3, 0.24, -0.4), lPole: v(0.6, 1, 0), rPole: v(-0.3, 1, 0.3) }),
    deep: with_(MOUNT, { lean: 0.9, crouch: 0.56, headPitch: 0.7, headYaw: 0.4, lw: tw(0.38, 0.1, -0.66), rw: tw(0.3, 0.28, -0.46), lPole: v(0.6, 1, 0), rPole: v(-0.3, 1, 0.3) }),
  },
  bot: P.americana_t2.bot };
// ---- on top, back control: rear-naked choke and an armbar off the back
P.rnc_t4 = { pos: 4, atk: 'top', d: 0.36, flip: true, tap: 'bot:r',
  top: {
    mid: with_(SEATT, { la: tw(0.25, 0.25, -0.35), ra: tw(-0.25, 0.25, -0.35), lw: tw(-0.18, 0.75, -0.25), rw: tw(0.18, 0.72, -0.2) }),
    lock: with_(SEATT, { lean: 0.25, headYaw: 0.4, la: tw(0.24, 0.22, -0.3), ra: tw(-0.24, 0.22, -0.3), lw: tw(0.1, 0.8, -0.04), rw: tw(-0.1, 0.78, -0.02), lPole: v(0.9, -0.2, -0.3), rPole: v(-0.9, 0.2, -0.3) }),
    deep: with_(SEATT, { lean: 0.1, crouch: 0.78, headYaw: 0.45, la: tw(0.24, 0.22, -0.3), ra: tw(-0.24, 0.22, -0.3), lw: tw(0.08, 0.84, 0.0), rw: tw(-0.08, 0.8, 0.02), lPole: v(0.9, -0.2, -0.3), rPole: v(-0.9, 0.2, -0.3) }),
  },
  bot: {
    mid: with_(SEATB, { lw: bw(0.05, 0.85, -0.2), rw: bw(-0.05, 0.82, -0.2) }),
    lock: with_(SEATB, { lean: -0.2, headPitch: -0.2, lw: bw(-0.08, 0.8, -0.12), rw: bw(0.08, 0.78, -0.12), lPole: v(0.8, -0.6, 0.3), rPole: v(-0.8, -0.6, 0.3) }),
    deep: with_(SEATB, { lean: -0.3, headPitch: -0.4, lw: bw(-0.1, 0.8, -0.1), rw: bw(0.1, 0.78, -0.1), lPole: v(0.8, -0.6, 0.3), rPole: v(-0.8, -0.6, 0.3) }),
    tap: { rw: bw(0.4, 0.6, -0.3) },
  } };
P.armbar_t4 = { pos: 4, atk: 'top', d: 0.34, flip: true, tap: 'bot:l',
  top: {
    mid: with_(SEATT, { la: tw(0.25, 0.25, -0.35), ra: tw(-0.25, 0.25, -0.35), lw: tw(0.2, 0.7, -0.3), rw: tw(0.15, 0.68, -0.25) }),
    lock: with_(SEATT, { lean: -0.6, crouch: 0.78, side: 0.2, la: tw(0.1, 0.5, -0.5), ra: tw(-0.3, 0.3, -0.45), lkPole: v(0.5, 1, 0), lw: tw(0.25, 0.6, -0.15), rw: tw(0.2, 0.62, -0.12) }),
    deep: with_(SEATT, { lean: -0.85, crouch: 0.8, side: 0.25, la: tw(0.1, 0.52, -0.5), ra: tw(-0.3, 0.3, -0.45), lkPole: v(0.5, 1, 0), lw: tw(0.27, 0.6, -0.08), rw: tw(0.22, 0.62, -0.05) }),
  },
  bot: {
    mid: with_(SEATB, {}),
    lock: with_(SEATB, { lean: -0.35, lw: bw(0.25, 0.62, -0.1), lPole: v(1, 0, 0) }),
    deep: with_(SEATB, { lean: -0.5, lw: bw(0.27, 0.62, -0.05), lPole: v(1, 0, 0) }),
    tap: { rw: bw(-0.4, 0.55, -0.1) },
  } };
// the back-control position itself (idle loops) and taking the back from mount (by progress)
const BACK_T = with_(SEATT, { lean: 0.05, side: 0.15, headYaw: 0.45, la: tw(0.24, 0.24, -0.36), ra: tw(-0.24, 0.24, -0.36), lw: tw(0.2, 0.72, -0.28), rw: tw(-0.16, 0.68, -0.25) });
const BACK_B = with_(SEATB, { lw: bw(0.22, 0.5, -0.25), rw: bw(-0.22, 0.5, -0.25) });

const base = (pos, role) => role === 'top' ? [TOP, TOP, SIDE, MOUNT, BACK_T][pos] : [GUARD, HALF, FLAT, FLAT, BACK_B][pos];
const T_KEYS = [[0, 'base'], [0.4, 'mid'], [0.75, 'lock'], [0.9, 'deep'], [0.95, 'tap'], [1.0, 'deep']];
function pairFrames(name, p, role) {
  const keys = p[role], d1 = p.d, d0 = D0[p.pos];
  const poses = {}; let last = base(p.pos, role);
  for (const k of ['mid', 'lock', 'deep']) poses[k] = last = keys[k] ? { ...last, ...keys[k] } : last;
  poses.base = base(p.pos, role);
  poses.tap = keys.tap ? { ...poses.deep, ...keys.tap } : poses.deep;
  const dAt = { base: d0, mid: (d0 + d1) / 2, lock: d1, deep: d1, tap: d1 };
  const flip = p.flip && role === 'bot';
  const conv = (o, d) => { const full = { ...STANCE, ...o }; return role === 'top' ? topConv(full, p.pos === 2 ? 'side' : d) : flip ? toFlip(full) : full; };
  const pts = T_KEYS.map(([t, k]) => [t * LEN, conv(poses[k], dAt[k])]);
  const n = Math.round(LEN * FPS) + 1, out = [];
  for (let f = 0; f < n; f++) {
    const t = f / FPS; let i = 0; while (i < pts.length - 2 && pts[i + 1][0] <= t) i++;
    const [t0, p0] = pts[i], [t1, p1] = pts[i + 1], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
    out.push(landmarks(lerpP(p0, p1, u * u * (3 - 2 * u))));
  }
  return out;
}
// a simple loop or progress clip from key poses, in one body's frame (W or W turned for the back)
function simple(keys, role, d, flip) {
  const T = keys[keys.length - 1][0], n = Math.round(T * FPS) + 1, out = [];
  const pts = keys.map(([t, o]) => { const full = { ...STANCE, ...o }; return [t, role === 'top' ? topConv(full, d) : flip ? toFlip(full) : full]; });
  for (let f = 0; f < n; f++) {
    const t = Math.min(T, f / FPS); let i = 0; while (i < pts.length - 2 && pts[i + 1][0] <= t) i++;
    const [t0, p0] = pts[i], [t1, p1] = pts[i + 1], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
    out.push(landmarks(lerpP(p0, p1, u * u * (3 - 2 * u))));
  }
  return out;
}

// a progress clip where each key also says how far apart the two roots are (dk, read by fighter.js), and
// whether this body's root is turned round (back control, underneath) at that key
function seq(keys, role) {
  const T = 1.0, n = Math.round(T * FPS) + 1, out = [];
  const pts = keys.map(([t, o, d, flip]) => { const full = { ...STANCE, ...o }; return [t, role === 'top' ? toTop(full, d) : flip ? toFlip(full) : full]; });
  for (let f = 0; f < n; f++) {
    const t = Math.min(T, f / FPS); let i = 0; while (i < pts.length - 2 && pts[i + 1][0] <= t) i++;
    const [t0, p0] = pts[i], [t1, p1] = pts[i + 1], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
    out.push(landmarks(lerpP(p0, p1, u * u * (3 - 2 * u))));
  }
  return out;
}
const dk = (keys) => keys.map(([t, , d]) => [t, d]);
// sitting up, knees hugged in: the compact shape the one underneath turns round in (own frame)
const TUCK = with_(SEATB, { crouch: 0.74, lean: 0.3, headPitch: 0.35, la: v(0.16, 0.07, 0.36), ra: v(-0.16, 0.07, 0.34), lkPole: v(0.4, 1, 0.4), rkPole: v(-0.4, 1, 0.4),
  lToe: v(0, 0, 1), rToe: v(0, 0, 1), lw: v(0.17, 0.5, 0.3), rw: v(-0.17, 0.5, 0.3), lPole: v(1, -0.3, 0), rPole: v(-1, -0.3, 0) });
// up on the knees behind them, hands on their shoulders (on top, mid back-take)
const KNEEL = with_(TOP, { lean: 0.3, crouch: 0.36, headPitch: 0.3, lw: tw(0.2, 0.66, 0.08), rw: tw(-0.2, 0.66, 0.08) });
// unhooked, sitting back on the hands (on top, as the one in front turns in)
const SITBACK = with_(SEATT, { lean: -0.75, crouch: 0.78, headPitch: -0.1, la: v(0.32, 0.25, 0.42), ra: v(-0.32, 0.25, 0.42), lkPole: v(1, 1, 0), rkPole: v(-1, 1, 0),
  lw: v(0.26, 0.12, -0.3), rw: v(-0.26, 0.12, -0.3), lPole: v(0.5, 0.2, 0.6), rPole: v(-0.5, 0.2, 0.6) });
const TRANS = {
  // taking the back from mount: the one on top rises off the hips onto their knees, the one underneath sits up
  // and turns away (the turn is the root, see fighter.js), then they settle in with the hooks
  gBackT: { role: 'top', keys: [[0, MOUNT, D0[3]], [0.3, KNEEL, 0.66], [0.7, KNEEL, 0.66], [1, BACK_T, D0[4]]] },
  gBackB: { role: 'bot', keys: [[0, FLAT], [0.3, TUCK], [0.7, TUCK, 0, true], [1, BACK_B, 0, true]], turn: [0.3, 0.7, 0, 1] },
  // turning in from back control: the one behind unhooks and sits back, the one in front turns to face them
  // and ends up kneeling in their guard (the roles swap when it completes)
  gTurnT: { role: 'top', keys: [[0, BACK_T, D0[4]], [0.3, SITBACK, 0.5], [0.7, SITBACK, 0.5], [1, GUARD, 0.4]] },
  gTurnB: { role: 'bot', keys: [[0, BACK_B, 0, true], [0.3, TUCK, 0, true], [0.7, TUCK], [1, TOP]], turn: [0.3, 0.7, 1, 0], off: [0.7, 1, 0, GO[0]] },
};
// sweeps: the one underneath rolls the other over and comes up on top (both bodies, by progress)
for (const [pos, to, name] of [[0, 1, 'guard'], [1, 1, 'half'], [3, 0, 'mount']]) {
  const b0 = [GUARD, HALF, FLAT, FLAT][pos], t0 = [TOP, TOP, SIDE, MOUNT][pos], b1 = [GUARD, HALF][to];
  TRANS['gSweepA' + pos] = { role: 'bot', keys: [[0, b0], [0.4, with_(b0, { side: 0.65, crouch: 0.66, lean: -0.95, headPitch: -0.6 })], [0.72, with_(TOP, { side: 0.35, lean: 0.75, crouch: 0.52, headPitch: 0.3 })], [1, TOP]], off: [0.3, 1, 0, GO[to]] };
  TRANS['gSweepD' + pos] = { role: 'bot', keys: [[0, t0], [0.4, with_(t0, { side: -0.65, lean: 0.2, crouch: 0.56 })], [0.72, with_(BOTTOM, { side: -0.4, crouch: 0.72, lean: -1.0 })], [1, b1]], off: [0, 0.7, GO[pos], 0] };
}
// ground strikes from each position on top: wind up, land on the head, back
const gp = (base, hit, wind) => [[0, base], [0.1, with_(base, wind)], [0.2, with_(base, hit)], [0.4, base]];
const STRIKES = {
  gpMount: { keys: gp(MOUNT, { rw: tw(0.04, 0.32, -0.62), shYaw: 0.3, lean: 0.5, crouch: 0.5, rPole: v(-0.6, 0.2, -0.3) }, { rw: tw(-0.2, 1.15, 0.05), shYaw: -0.45, lean: 0.12, rPole: v(-0.6, 0.4, -0.4) }), d: D0[3] },
  gpSide: { keys: gp(SIDE, { rw: tw(-0.02, 0.3, -0.66), shYaw: 0.3, lean: 0.95 }, { rw: tw(-0.4, 0.95, -0.45), shYaw: -0.4, lean: 0.7, rPole: v(-0.6, 0.4, -0.4) }), d: 'side' },
  gpBack: { keys: gp(BACK_T, { rw: tw(-0.14, 0.92, -0.12), shYaw: 0.25, lean: 0.2, rPole: v(-0.6, 0.2, 0.3) }, { rw: tw(-0.32, 0.95, 0.12), shYaw: -0.35, rPole: v(-0.6, 0.4, -0.3) }), d: D0[4] },
};
const BACKHIT = [[0, BACK_B], [0.06, with_(BACK_B, { lean: 0.05, headYaw: 0.45, headPitch: 0.35, side: -0.12 })], [0.3, BACK_B]];

export const PAIRS = P;
export const POSES = { TUCK, KNEEL, SITBACK, BACK_B, BACK_T, MOUNT, SIDE, FLAT };
export function build() {
  const rt = makeRetargeter({ rig: loadRig(), hinges });
  const out = { fps: FPS, bones: BONES, clips: {} };
  const add = (name, frames, meta) => { const c = encodeClip(frames.map((L) => rt.solve(L))); c.meta = { source: 'grapple', ...meta }; out.clips[name] = c; };
  for (const [name, p] of Object.entries(P)) {
    const [tr, th] = p.tap.split(':');
    for (const role of ['top', 'bot']) add(`S_${name}_${role === p.atk ? 'a' : 'd'}`, pairFrames(name, p, role), { pair: name, role, d0: D0[p.pos], d1: p.d, flip: !!(p.flip && role === 'bot'), tapHand: tr === role ? th : undefined });
  }
  const dB = 0.4 - GO[4];
  add('groundBackT', simple([[0, BACK_T], [0.7, with_(BACK_T, { lean: 0.18, lw: tw(0.18, 0.76, -0.3) })], [1.4, BACK_T]], 'top', dB), { loop: true });
  add('groundBackB', simple([[0, BACK_B], [0.7, with_(BACK_B, { lean: -0.2, headPitch: 0.05 })], [1.4, BACK_B]], 'bot', dB, true), { loop: true, flip: true });
  // taking the back from mount: the one on top slides round behind as the one underneath turns and sits up
  add('gBackT', simple([[0, MOUNT], [0.5, with_(MOUNT, { lean: 0.5, side: 0.3, lw: tw(0.3, 0.3, -0.3), rw: tw(-0.2, 0.4, -0.4) })], [1.0, BACK_T]], 'top', dB), {});
  for (const [name, c] of Object.entries(TRANS)) {
    const meta = { dk: c.role === 'top' ? dk(c.keys) : undefined, turn: c.turn, off: c.off };
    add(name, seq(c.keys, c.role), meta);
  }
  for (const [name, c] of Object.entries(STRIKES)) add(name, simple(c.keys, 'top', c.d), { impact: 0.2, limb: 'hand_r' });
  add('gBackHit', simple(BACKHIT, 'bot', dB, true), { flip: true });
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pi = process.argv.indexOf('--probe');
  if (pi > 0) {
    const name = process.argv[pi + 1], p = P[name];
    const f = (q) => `(${q.x.toFixed(2)},${q.y.toFixed(2)},${q.z.toFixed(2)})`;
    for (const role of ['top', 'bot']) {
      const fr = pairFrames(name, p, role), L = fr[Math.round(0.75 * LEN * FPS)];
      const W = (q) => role === 'top' ? v(-q.x, q.y, p.d - q.z) : p.flip ? v(-q.x, q.y, -q.z) : q;
      console.log(role, Object.entries(L).filter(([k]) => /nose|shoulder|wrist|knee|ankle|hip/.test(k)).map(([k, q]) => k + f(W(q))).join(' '));
    }
  } else {
    const out = build();
    fs.writeFileSync(here + '../assets/clips-grapple.json', JSON.stringify(out));
    console.log('wrote', Object.keys(out.clips).length, 'clips', fs.statSync(here + '../assets/clips-grapple.json').size, 'bytes');
  }
}
