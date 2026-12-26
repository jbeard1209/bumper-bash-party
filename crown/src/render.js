// Crown Snatch 3D view (v3): a floating sky-arena board of any shape (2 to 6 seats), live territory
// painted on the tiles, toy pieces whose look shows what they strike, thrones, shrines and the crown.
// Performance rules (Safari on a Mac is the target): every light is created once at start,
// materials are shared and compiled on the loading screen, per-tile effects live in one instanced
// overlay, and particles/rings/bolts come from fixed pools. Boards are built once per seat count
// and cached, so starting a match never leaks GPU memory.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARDS, DIRS, RULES, canBreach, cheb } from './sim.js';

export const TEAM = [
  { name: 'Ruby',   hex: 0xff4d6d, css: '#ff4d6d', dark: 0xa3163a },
  { name: 'Cobalt', hex: 0x3d8bff, css: '#3d8bff', dark: 0x1a3f9e },
  { name: 'Jade',   hex: 0x2fd27a, css: '#2fd27a', dark: 0x13784a },
  { name: 'Amber',  hex: 0xff9a2e, css: '#ff9a2e', dark: 0xa0520c },
  { name: 'Violet', hex: 0xb06bff, css: '#b06bff', dark: 0x5d2aa8 },
  { name: 'Teal',   hex: 0x22d6d6, css: '#22d6d6', dark: 0x0e7f86 },
];
const GOLD = 0xffc83d;
// owned ground is a light wash of the team colour, so pieces stand out against it (Clash-style: the arena
// stays calm, the troops carry the colour)
const PAINT_A = 0.62, PAINT_LIFT = 0.32;
// pieces stand well over a square: at phone size the shapes have to read on their own
export const PIECE_SCALE = 1.75;
// every kind of piece has its own body colour (muted, so it never reads as a team); the team shows on
// the cap on its head and the disc under its feet
const KIND_COL = {
  scout: { color: 0xf4ecd8 }, pike: { color: 0xb5562e, roughness: 0.55 }, lancer: { color: 0x2c3a6b },
  hopper: { color: 0xf0d43a }, archer: { color: 0x4c7a3c }, assassin: { color: 0x2a2630 }, ram: { color: 0x7a4a28, roughness: 0.75 },
  catapult: { color: 0xc8955a, roughness: 0.8 }, champion: { color: 0xe4e6f0, metalness: 0.85, roughness: 0.22 },
  wall: { color: 0xb9b2a6, roughness: 0.85 }, keg: { color: 0x26222c, roughness: 0.5 },
};
export const KIND_ICON = { scout: '👟', pike: '🔱', lancer: '🐎', hopper: '🐸', archer: '🏹', assassin: '🗡', ram: '🐏', catapult: '🪨', champion: '👑', wall: '🧱', keg: '💣' };
export const KIND_CSS = Object.fromEntries(Object.entries(KIND_COL).map(([k, v]) => [k, '#' + v.color.toString(16).padStart(6, '0')]));
const KINDS = ['scout', 'pike', 'lancer', 'hopper', 'archer', 'assassin', 'ram', 'catapult', 'champion', 'wall', 'keg'];
// how tall each piece stands (for labels)
export const PIECE_H = { scout: 0.75, pike: 1.0, lancer: 1.05, hopper: 0.8, archer: 1.15, assassin: 1.05, ram: 0.75, catapult: 0.95, champion: 1.25, wall: 0.7, keg: 0.6 };

// size tells the role at a glance: tanks are big, fragile pieces small (like a card game's troops)
export const ROLE_SCALE = { scout: 0.8, pike: 0.74, lancer: 1.08, hopper: 0.95, archer: 0.9, assassin: 0.9, ram: 1.25, catapult: 1.1, champion: 1.3, wall: 1.0, keg: 1 };
// the role line under every head tag: how it fights and what it beats (numbers, no advice)
//   ✊ melee · 🎯n shoots n squares · 💥 splash · ⤴ jumps over · » charge · ⟲ turns to strike all round
//   🛡 tank / blocker · 🏃 no attack · ×3 three bodies for one card · ⟲all every swing hits everything in reach
export const ROLE_TAG = (k, C) => {
  const r = [];
  if (C.squad) r.push('×' + C.squad);
  if (!C.dmg) r.push(C.runner ? '🏃' : '🛡');
  else if (C.zone === 'lob') r.push('💥' + (C.splash ? '3x3' : ''));
  else if (/^line:(\d)/.test(C.zone) && +C.zone.split(':')[1] > 2) r.push('🎯' + C.zone.split(':')[1]);
  else r.push('✊');
  if (C.move === 'hop') r.push('⤴');
  if (C.charge) r.push('»' + C.charge);
  if (C.sweep) r.push('⟲all'); else if (C.turns) r.push('⟲');
  if (C.dmg && C.hp >= 20) r.push('🛡');
  if (C.vs) { const by = {}; for (const [t, x] of Object.entries(C.vs)) (by[x] = by[x] || []).push(KIND_ICON[t] || t); for (const [x, ts] of Object.entries(by)) r.push('×' + x + ts.join('')); }
  return r.join(' ');
};
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
// ---------------------------------------------------------------- geometry kit
function lathe(pts, seg = 18) { return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); }
function tr(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s)));
  return g;
}
function clean(g) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
const merge = (list) => mergeGeometries(list.map(clean));
const BASE = (r = 0.34) => lathe([[0, 0], [r, 0], [r + 0.02, 0.05], [r - 0.01, 0.1], [r - 0.09, 0.13], [0, 0.13]]);
// a cone pointing along +x (for spear tips, prongs, spikes)
const tip = (len, r, x, y, z = 0, yaw = 0) => tr(new THREE.ConeGeometry(r, len, 8), x, y, z, 0, yaw, -Math.PI / 2);
// a rod along +x
const rod = (len, r, x, y, z = 0, yaw = 0) => tr(new THREE.CylinderGeometry(r, r, len, 6), x, y, z, 0, yaw, Math.PI / 2);

// Every piece faces +x. Its gold parts point where it strikes, so the look tells you the move.
function pieceGeo(kind) {
  const body = [], gold = [], team = [], wpn = []; let piv = [0, 0, 0], rest = 0;
  // the team cap: a big round knob in team colour on top of the piece
  const cap = (x, y, z = 0, r = 0.13) => team.push(tr(new THREE.SphereGeometry(r, 14, 10), x, y, z), tr(new THREE.CylinderGeometry(r * 0.55, r * 0.85, r * 0.7, 12), x, y - r * 0.75, z));
  switch (kind) {
    case 'scout': // the Runner: small and quick, no weapon; swept-back gold wings and a paint brush trailing behind
      // its own shape: one big wheel under a round head, leaning into the run
      gold.push(tr(new THREE.TorusGeometry(0.19, 0.06, 8, 20), 0, 0.27, 0));
      body.push(tr(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 10), 0, 0.27, 0, Math.PI / 2));
      body.push(tr(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 8), 0.02, 0.42, 0, 0, 0, -0.25));
      body.push(tr(new THREE.SphereGeometry(0.15, 14, 10), 0.06, 0.55));
      team.push(BASE(0.28), tr(new THREE.BoxGeometry(0.06, 0.06, 0.22), 0.13, 0.54, 0)); // visor
      for (const sd of [-1, 1]) gold.push(tr(new THREE.ConeGeometry(0.05, 0.3, 6), -0.12, 0.56, sd * 0.13, sd * 0.5, 0, Math.PI / 2 + 0.35)); // wings
      gold.push(rod(0.3, 0.025, -0.3, 0.2)); body.push(tr(new THREE.SphereGeometry(0.09, 10, 8).scale(1.5, 0.7, 1.2), -0.47, 0.14, 0)); // brush
      cap(0, 0.74, 0, 0.12);
      break;
    case 'lancer': // a long spear that reaches into the next two squares
      // its own shape: a horse, like a chess knight, carrying the spear
      body.push(tr(new THREE.CapsuleGeometry(0.16, 0.36, 4, 12), 0, 0.5, 0, 0, 0, Math.PI / 2));
      for (const [x, z] of [[-0.2, -0.09], [-0.2, 0.09], [0.18, -0.09], [0.18, 0.09]]) body.push(tr(new THREE.CylinderGeometry(0.04, 0.035, 0.36, 6), x, 0.27, z));
      body.push(tr(new RoundedBoxGeometry(0.16, 0.36, 0.14, 2, 0.05), 0.3, 0.72, 0, 0, 0, -0.45)); // neck
      body.push(tr(new RoundedBoxGeometry(0.3, 0.14, 0.14, 2, 0.05), 0.44, 0.88, 0, 0, 0, -0.3)); // head
      for (const e of [-1, 1]) body.push(tr(new THREE.ConeGeometry(0.035, 0.1, 5), 0.34, 0.99, e * 0.05)); // ears
      gold.push(tr(new RoundedBoxGeometry(0.06, 0.26, 0.15, 1, 0.02), 0.2, 0.84, 0, 0, 0, -0.45)); // mane
      team.push(BASE(), tr(new RoundedBoxGeometry(0.34, 0.05, 0.36, 2, 0.02), -0.04, 0.66, 0)); // saddle cloth
      cap(-0.06, 0.8, 0, 0.13);
      wpn.push(rod(1.55, 0.03, 0.55, 0.62, 0.2), tip(0.3, 0.07, 1.45, 0.62, 0.2)); piv = [0, 0.62, 0.2]; rest = 1.15; // the lance is carried upright and comes down only on the strike
      break;
    case 'hopper': // a springy blob with four gold spikes to the corner squares
      body.push(tr(new THREE.SphereGeometry(0.27, 16, 12), 0, 0.5, 0, 0, 0, 0, 1).scale(1, 0.8, 1));
      for (const e of [-1, 1]) body.push(tr(new THREE.SphereGeometry(0.075, 10, 8), 0.2, 0.66, e * 0.1));
      for (let k = 0; k < 3; k++) gold.push(tr(new THREE.TorusGeometry(0.14 - k * 0.015, 0.03, 6, 16), 0, 0.12 + k * 0.08, 0, Math.PI / 2));
      cap(-0.04, 0.83, 0, 0.13);
      team.push(BASE(0.24));
      for (const a of [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4]) gold.push(tip(0.32, 0.06, 0.34 * Math.cos(a), 0.48, -0.34 * Math.sin(a), a));
      break;
    case 'archer': // a bow and an arrow aimed down its line
      // its own shape: a tall robe cone with a pointed hood
      body.push(tr(new THREE.ConeGeometry(0.26, 0.78, 14), 0, 0.51));
      body.push(tr(new THREE.SphereGeometry(0.12, 12, 8), 0.02, 0.86));
      body.push(tr(new THREE.ConeGeometry(0.15, 0.36, 12), -0.02, 1.06, 0, 0, 0, 0.25)); // hood point
      team.push(BASE(0.3)); cap(-0.08, 1.28, 0, 0.11);
      gold.push(tr(new THREE.TorusGeometry(0.3, 0.025, 6, 20, Math.PI), 0.18, 0.55, 0, Math.PI / 2, 0, -Math.PI / 2)); // bow
      gold.push(rod(0.62, 0.015, 0.3, 0.55), tip(0.14, 0.045, 0.66, 0.55)); // arrow
      gold.push(tr(new THREE.CylinderGeometry(0.06, 0.05, 0.36, 8), -0.16, 0.6, 0.06, 0.4, 0, 0.3)); // quiver
      break;
    case 'warden': // a squat drum ringed by a shield and eight studs: it guards every side
      body.push(lathe([[0, 0.12], [0.33, 0.12], [0.32, 0.5], [0.27, 0.58], [0, 0.6]], 24));
      body.push(tr(new THREE.SphereGeometry(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.58));
      team.push(BASE(0.4), tr(new THREE.TorusGeometry(0.37, 0.05, 8, 28), 0, 0.32, 0, Math.PI / 2));
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; gold.push(tr(new THREE.ConeGeometry(0.05, 0.14, 6), Math.cos(a) * 0.44, 0.32, Math.sin(a) * 0.44, 0, -a, -Math.PI / 2)); }
      gold.push(tr(new THREE.SphereGeometry(0.05, 8, 6), 0, 0.8));
      break;
    case 'banner': // a tall flag: it claims ground, it never fights
      body.push(lathe([[0, 0.12], [0.24, 0.12], [0.12, 0.3], [0, 0.32]]));
      body.push(tr(new RoundedBoxGeometry(0.62, 0.42, 0.04, 2, 0.02), 0.33, 1.1, 0)); // flag
      team.push(BASE(0.34), tr(new THREE.CylinderGeometry(0.03, 0.035, 1.35, 8), 0, 0.82), tr(new THREE.OctahedronGeometry(0.08), 0, 1.55));
      gold.push(tr(new THREE.TorusGeometry(0.34, 0.02, 6, 28), 0, 0.14, 0, Math.PI / 2));
      break;
    case 'ram': // a log on wheels with a battering head in front
      body.push(tr(new THREE.CylinderGeometry(0.17, 0.17, 0.85, 12), 0, 0.36, 0, 0, 0, Math.PI / 2));
      body.push(tr(new RoundedBoxGeometry(0.5, 0.18, 0.5, 2, 0.05), -0.05, 0.6, 0));
      gold.push(tr(new THREE.SphereGeometry(0.21, 14, 10), 0.46, 0.36, 0));
      for (const e of [-1, 1]) gold.push(tr(new THREE.TorusGeometry(0.1, 0.035, 6, 12, Math.PI * 1.3), 0.44, 0.48, e * 0.16, 0, 0, 0));
      for (const [x, z] of [[-0.25, -0.24], [-0.25, 0.24], [0.2, -0.24], [0.2, 0.24]]) gold.push(tr(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), x, 0.12, z, Math.PI / 2));
      team.push(tr(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 6), -0.2, 0.9, 0), tr(new THREE.BoxGeometry(0.3, 0.2, 0.03), -0.05, 1.02, 0)); cap(-0.2, 1.18, 0, 0.1); // pennant
      break;
    case 'champion': // big, crowned, sword forward and a shield: guards all round and 2 ahead
      body.push(lathe([[0, 0.12], [0.32, 0.12], [0.24, 0.35], [0.2, 0.7], [0.27, 0.78], [0, 0.8]], 22));
      body.push(tr(new RoundedBoxGeometry(0.3, 0.18, 0.62, 2, 0.06), 0, 0.78));
      body.push(tr(new THREE.SphereGeometry(0.18, 14, 10), 0, 0.98));
      team.push(BASE(0.4), tr(new THREE.TorusGeometry(0.17, 0.03, 6, 18), 0, 1.06, 0, Math.PI / 2));
      for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; gold.push(tr(new THREE.ConeGeometry(0.035, 0.12, 5), Math.cos(a) * 0.16, 1.15, Math.sin(a) * 0.16)); }
      cap(0, 1.24, 0, 0.12);
      wpn.push(rod(1.1, 0.04, 0.62, 0.55, 0.22), tip(0.24, 0.08, 1.25, 0.55, 0.22), tr(new THREE.BoxGeometry(0.06, 0.06, 0.28), 0.1, 0.55, 0.22)); piv = [0.05, 0.55, 0.22]; rest = 1.05; // sword raised, swung down on the strike
      gold.push(tr(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16), 0.05, 0.5, -0.32, Math.PI / 2));
      break;
    case 'pike': // a short, square fellow behind a fan of three pikes: it jabs the three squares in front
      // its own shape: a square block body
      body.push(tr(new RoundedBoxGeometry(0.44, 0.44, 0.44, 2, 0.06), 0, 0.36));
      body.push(tr(new THREE.SphereGeometry(0.15, 14, 10), 0, 0.7));
      team.push(BASE(0.32)); gold.push(tr(new THREE.CylinderGeometry(0.17, 0.19, 0.08, 12), 0, 0.82)); cap(0, 0.97, 0, 0.12); // kettle helm brim + cap
      gold.push(tr(new RoundedBoxGeometry(0.08, 0.42, 0.42, 2, 0.03), 0.24, 0.4, 0)); // shield
      for (const a of [-0.55, 0, 0.55]) wpn.push(rod(0.85, 0.022, 0.42 * Math.cos(a), 0.46, -0.42 * Math.sin(a), a), tip(0.2, 0.05, 0.88 * Math.cos(a), 0.46, -0.88 * Math.sin(a), a));
      piv = [0.05, 0.46, 0]; rest = 0.95; // pikes up at rest, level on the jab
      break;
    case 'assassin': // a slim hooded figure with two daggers held out on the diagonals
      // its own shape: a dark diamond shard
      body.push(new THREE.OctahedronGeometry(0.3).scale(0.75, 1.45, 0.75).translate(0, 0.58, 0));
      body.push(tr(new THREE.ConeGeometry(0.14, 0.3, 4), 0, 0.98, 0, 0, Math.PI / 4)); // hood
      team.push(BASE(0.26)); gold.push(tr(new THREE.BoxGeometry(0.05, 0.03, 0.16), 0.13, 0.72, 0)); cap(0, 1.2, 0, 0.11); // eye slit
      for (const sd of [-1, 1]) gold.push(rod(0.34, 0.02, 0.24, 0.46, sd * 0.24, sd * -Math.PI / 4), tip(0.22, 0.05, 0.47, 0.46, sd * 0.47, sd * -Math.PI / 4));
      break;
    case 'catapult': // a wooden cart with a throwing arm and a boulder: it lobs over the front line
      body.push(tr(new RoundedBoxGeometry(0.72, 0.16, 0.5, 2, 0.04), 0, 0.24, 0));
      body.push(tr(new THREE.BoxGeometry(0.08, 0.36, 0.08), -0.05, 0.48, 0.18), tr(new THREE.BoxGeometry(0.08, 0.36, 0.08), -0.05, 0.48, -0.18));
      body.push(tr(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 6), 0.05, 0.58, 0, 0, 0, -1.05)); // arm
      gold.push(tr(new THREE.CylinderGeometry(0.05, 0.05, 0.44, 8), -0.05, 0.62, 0, Math.PI / 2)); // axle
      gold.push(tr(new THREE.SphereGeometry(0.13, 12, 8), -0.34, 0.83, 0)); // boulder in the bucket
      for (const [x, z] of [[-0.24, -0.27], [-0.24, 0.27], [0.24, -0.27], [0.24, 0.27]]) gold.push(tr(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), x, 0.12, z, Math.PI / 2));
      team.push(tr(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6), 0.28, 0.55, 0.2), tr(new THREE.BoxGeometry(0.28, 0.18, 0.03), 0.42, 0.72, 0.2)); cap(0.28, 0.86, 0.2, 0.1); // pennant
      break;
    case 'wall':
      body.push(tr(new RoundedBoxGeometry(0.86, 0.6, 0.86, 3, 0.1), 0, 0.3));
      team.push(tr(new RoundedBoxGeometry(0.9, 0.09, 0.9, 2, 0.03), 0, 0.48), tr(new RoundedBoxGeometry(0.92, 0.07, 0.92, 2, 0.03), 0, 0.06)); cap(0, 0.7, 0, 0.12);
      for (const [x, z] of [[-0.34, -0.34], [-0.34, 0.34], [0.34, -0.34], [0.34, 0.34]]) gold.push(tr(new RoundedBoxGeometry(0.16, 0.14, 0.16, 2, 0.03), x, 0.6, z)); // battlements
      break;
    case 'keg': // the Firebomb: a round black bomb with a lit fuse, banded in team colour
      body.push(tr(new THREE.SphereGeometry(0.3, 18, 14), 0, 0.32));
      team.push(tr(new THREE.TorusGeometry(0.3, 0.04, 6, 22), 0, 0.32, 0, Math.PI / 2));
      gold.push(tr(new THREE.CylinderGeometry(0.08, 0.1, 0.1, 10), 0, 0.64), tr(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 6), 0.05, 0.78, 0, 0, 0, -0.5), tr(new THREE.SphereGeometry(0.06, 8, 6), 0.12, 0.88, 0));
      break;
  }
  return { body: merge(body), gold: merge(gold), team: merge(team), wpn: wpn.length ? merge(wpn).translate(-piv[0], -piv[1], -piv[2]) : null, piv, rest };
}
function throneGeo() {
  const body = merge([
    tr(new RoundedBoxGeometry(0.9, 0.5, 0.75, 2, 0.08), 0, 0.55, 0),
    tr(new RoundedBoxGeometry(0.9, 1.25, 0.22, 2, 0.08), 0, 1.15, -0.33),
    tr(new RoundedBoxGeometry(0.16, 0.5, 0.7, 2, 0.06), -0.44, 0.9, 0), tr(new RoundedBoxGeometry(0.16, 0.5, 0.7, 2, 0.06), 0.44, 0.9, 0),
  ]);
  const gold = merge([
    tr(new RoundedBoxGeometry(1.0, 0.3, 1.0, 2, 0.06), 0, 0.15, 0),
    tr(new RoundedBoxGeometry(0.98, 0.08, 0.3, 1, 0.03), 0, 1.8, -0.33),
    ...[0, 1, 2, 3, 4].map((k) => tr(new THREE.ConeGeometry(0.07, 0.26, 4), -0.36 + k * 0.18, 1.96, -0.33)),
    tr(new THREE.SphereGeometry(0.1, 12, 8), 0, 1.3, -0.2),
  ]);
  const cushion = merge([tr(new RoundedBoxGeometry(0.66, 0.1, 0.55, 2, 0.04), 0, 0.84, 0.04)]);
  return { body, gold, cushion };
}
function crownGeo() {
  const band = lathe([[0.3, 0], [0.33, 0.02], [0.33, 0.16], [0.3, 0.18], [0.29, 0.16], [0.29, 0.02]], 32);
  const spikes = [], gems = [];
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2;
    spikes.push(tr(new THREE.ConeGeometry(0.07, 0.26, 4), Math.cos(a) * 0.29, 0.3, Math.sin(a) * 0.29, 0, -a));
    spikes.push(tr(new THREE.SphereGeometry(0.04, 8, 6), Math.cos(a) * 0.29, 0.45, Math.sin(a) * 0.29));
    gems.push(tr(new THREE.OctahedronGeometry(0.055), Math.cos(a + 0.63) * 0.33, 0.09, Math.sin(a + 0.63) * 0.33));
  }
  return { gold: merge([band, ...spikes]), gems: merge(gems) };
}

// ---------------------------------------------------------------- particles
class Sparks {
  constructor(n) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      vertexShader: 'uniform float uScale; attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vC; void main(){ vec2 d = gl_PointCoord - .5; float a = smoothstep(.5, 0., length(d)); gl_FragColor = vec4(vC * a, a); }',
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.live = 0;
  }
  emit(x, y, z, color, count, speed = 2, up = 1.5, size = 0.12, life = 0.6) {
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.i; this.i = (this.i + 1) % this.n;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      this.vel[i * 3] = Math.cos(a) * s; this.vel[i * 3 + 1] = up * (0.4 + Math.random()); this.vel[i * 3 + 2] = Math.sin(a) * s;
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.life[i] = life * (0.6 + Math.random() * 0.6); this.size[i] = size * (0.6 + Math.random() * 0.8);
    }
    this.live = 1.5;
  }
  update(dt) {
    if (this.live <= 0) return; this.live -= dt;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.size[i]) this.size[i] = 0; continue; }
      this.life[i] -= dt; this.vel[i * 3 + 1] -= 5 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.05) { this.pos[i * 3 + 1] = 0.05; this.vel[i * 3 + 1] *= -0.35; }
      if (this.life[i] < 0.25) this.size[i] *= 0.88;
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.size.needsUpdate = true; g.attributes.color.needsUpdate = true;
  }
}

const yawOf = (f) => -Math.atan2(DIRS[f][1], DIRS[f][0]); // grid facing -> rotation about y (model faces +x)

// ---------------------------------------------------------------- the view
export class View {
  constructor(container) {
    const lo = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 500;
    this.lo = lo;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, lo ? 1.25 : 1.5));
    r.setSize(container.clientWidth || innerWidth, container.clientHeight || innerHeight);
    r.shadowMap.enabled = !lo; r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    container.appendChild(r.domElement);
    this.lbl = document.createElement('canvas'); this.lbl.className = 'lbl'; container.appendChild(this.lbl); this.g2 = this.lbl.getContext('2d');
    this.r = r; this.container = container;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.envRT = pm.fromScene(new RoomEnvironment(), 0.04); pm.dispose();
    this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = 0.5;
    this.scene.fog = new THREE.Fog(0x9d78d0, 40, 120);
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
    this.time = 0; this.shakeA = 0; this.attract = true;
    this.world = new THREE.Group(); this.scene.add(this.world);
    this.sparks = new Sparks(lo ? 700 : 1600); this.world.add(this.sparks.points);
    this.ents = new Map(); this.boards = {}; this.rot = 0; this.rotNow = 0;
    this.buildMaterials();
    this.buildSky();
    this.buildPools();
    this.crown = this.makeCrown(); this.world.add(this.crown);
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  buildMaterials() {
    this.geo = {}; for (const k of KINDS) this.geo[k] = pieceGeo(k);
    this.cgeo = crownGeo(); this.tgeo = throneGeo();
    const std = (o) => new THREE.MeshStandardMaterial(o);
    this.m = {
      gold: std({ color: GOLD, metalness: 0.85, roughness: 0.28 }),
      gem: std({ color: 0xff3d6e, emissive: 0x80102a, roughness: 0.15, metalness: 0.2 }),
      ice: new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false }),
      team: TEAM.map((t) => std({ color: t.hex, emissive: t.hex, emissiveIntensity: 0.28, roughness: 0.3, metalness: 0.05 })),
      kind: Object.fromEntries(KINDS.map((k) => [k, std(Object.assign({ roughness: 0.45, metalness: 0.05 }, KIND_COL[k]))])),
      boulder: std({ color: 0x8a7f74, roughness: 0.9, flatShading: true }),
      tether: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }),
      cape: TEAM.map((t) => std({ color: t.dark, roughness: 0.6, side: THREE.DoubleSide })),
      ghost: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: t.hex, transparent: true, opacity: 0.45, depthWrite: false })),
      ruin: std({ color: 0x8b8299, roughness: 0.9 }),
      ring: [...TEAM.map((t) => t.hex), 0xffc83d, 0xff8a1c, 0xbfe9ff, 0xffffff].map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })),
      bolt: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: new THREE.Color(t.hex).lerp(new THREE.Color(0xffffff), 0.45) })),
      beacon: new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      blob: new THREE.MeshBasicMaterial({ color: 0x2a1030, transparent: true, opacity: 0.22, depthWrite: false }),
      tile: std({ roughness: 0.55, metalness: 0 }),
      rock: std({ color: 0x8d6fb8, roughness: 0.9, flatShading: true }),
      slab: std({ color: 0x4b3a8c, roughness: 0.6 }),
      stone: std({ color: 0xf1e9ff, roughness: 0.7 }),
      plate: std({ color: 0xfff2c8, roughness: 0.35, metalness: 0.2 }),
      grass: std({ color: 0x7fd99a, roughness: 0.8, flatShading: true }),
      flagBlack: std({ color: 0x17121f, roughness: 0.7, side: THREE.DoubleSide }),
      arrowOff: new THREE.MeshBasicMaterial({ color: 0x2a1a55, transparent: true, opacity: 0.88, depthWrite: false }),
      arrowOn: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: t.hex })),
      flagRed: std({ color: 0xff2a3d, emissive: 0x8a0010, roughness: 0.5, side: THREE.DoubleSide }),
    };
    this.RING = { gold: 6, orange: 7, ice: 8, white: 9 };
    const g = document.createElement('canvas'); g.width = g.height = 64; const x = g.getContext('2d');
    const grd = x.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = grd; x.fillRect(0, 0, 64, 64);
    this.m.blob.alphaMap = new THREE.CanvasTexture(g);
    this.ovMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uT: { value: 0 } },
      // style: 0 fill (painted ground), 1 contested (stripes; aCap = capturer colour + progress), 2 dotted rim (preview / zone)
      vertexShader: 'attribute vec3 aOff; attribute vec4 aCol; attribute vec4 aCap; attribute float aSty; varying vec2 vU; varying vec4 vC; varying vec4 vK; varying float vS; void main(){ vU = uv; vC = aCol; vK = aCap; vS = aSty; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + aOff, 1.); }',
      fragmentShader: 'uniform float uT; varying vec2 vU; varying vec4 vC; varying vec4 vK; varying float vS; void main(){ if (vC.a < .01) discard; vec2 d = abs(vU - .5); float r = max(d.x, d.y); float box = smoothstep(.5, .46, r); float rim = smoothstep(.38, .47, r) * box; float a; vec3 c = vC.rgb; if (vS > 1.5) { float dots = step(.5, fract((vU.x + vU.y) * 4. + uT)); a = vC.a * (rim * (.5 + .5 * dots) + box * .25); } else if (vS > .5) { float s = step(.5, fract((vU.x - vU.y) * 3. - uT * .8)); c = mix(vec3(1.), c, s); a = vC.a * box * .85; float k = vK.a * .46; if (k > .01 && r < k) { c = vK.rgb; a = vC.a * .95; } float kr = smoothstep(k - .05, k, r) * smoothstep(k + .02, k, r); c = mix(c, vec3(1.), kr * step(.01, k)); } else { a = vC.a * (box * .82 + rim * .18); c = mix(c * .82, c, rim); } gl_FragColor = vec4(c, a); }',
    });
  }
  buildSky() {
    const S = this.scene;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x3a63d8) }, mid: { value: new THREE.Color(0xb48ae6) }, hor: { value: new THREE.Color(0xffc39a) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top, mid, hor; varying vec3 vP; void main(){ float h = vP.y; vec3 c = mix(hor, mid, smoothstep(-.1,.3,h)); c = mix(c, top, smoothstep(.3,.9,h)); c = mix(c, vec3(.69,.48,.85), smoothstep(.02,-.25,h)); c = mix(c, vec3(.27,.22,.6), smoothstep(-.25,-.85,h)); float sun = pow(max(0., dot(vP, normalize(vec3(.5,.12,-.85)))), 30.); c += vec3(1.,.85,.55)*sun*.9; gl_FragColor = vec4(c,1.); }',
    }));
    S.add(sky);
    S.add(new THREE.HemisphereLight(0xfff3e6, 0x6a4a8a, 0.9));
    const sun = new THREE.DirectionalLight(0xffeedd, 2.1);
    sun.position.set(-6, 16, 10); sun.castShadow = !this.lo;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 2, far: 50 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    S.add(sun); S.add(sun.target); this.sun = sun;
    const rim = new THREE.DirectionalLight(0xc8b0ff, 0.7); rim.position.set(6, 5, -10); S.add(rim);
    const puffs = []; const rnd = (a, b) => a + Math.random() * (b - a);
    for (let k = 0; k < 60; k++) {
      const a = Math.random() * Math.PI * 2, d = rnd(12, 70), x = Math.cos(a) * d, z = Math.sin(a) * d * 0.8;
      for (let j = 0; j < 3; j++) puffs.push(tr(new THREE.IcosahedronGeometry(rnd(1.2, 2.8), 1), x + rnd(-2, 2), rnd(-15, -11), z + rnd(-1.5, 1.5)));
    }
    const cl = new THREE.Mesh(merge(puffs), new THREE.MeshLambertMaterial({ color: 0xffd6ec, flatShading: true, emissive: 0x7a4a90, emissiveIntensity: 0.35 }));
    S.add(cl); this.clouds = cl;
  }
  // ---------------------------------------------------------------- boards (one per seat count, cached)
  boardFor(b) {
    const key = b.key || b.n; if (this.boards[key]) return this.boards[key];
    const { W, H } = b; const cx = (W - 1) / 2, cy = (H - 1) / 2;
    const G = new THREE.Group();
    const cells = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (b.kind[y * W + x] !== 0) cells.push([x, y]);
    const tileG = new RoundedBoxGeometry(0.94, 0.22, 0.94, 2, 0.05);
    const tiles = new THREE.InstancedMesh(tileG, this.m.tile, cells.length);
    const m4 = new THREE.Matrix4(); const col = new THREE.Color(); const tc = new THREE.Color();
    cells.forEach(([x, y], i) => {
      m4.makeTranslation(x - cx, -0.11, y - cy); tiles.setMatrixAt(i, m4);
      const light = (x + y) % 2 === 0; col.setHex(light ? 0xfff7ea : 0xe2d6f5);
      b.home.forEach((h, s) => { if (h[y * W + x]) col.lerp(tc.setHex(TEAM[s].hex), light ? 0.28 : 0.38); });
      tiles.setColorAt(i, col);
    });
    tiles.receiveShadow = true; G.add(tiles);
    // rocks (wilds)
    const rocks = [];
    for (const [x, y] of cells) if (b.kind[y * W + x] === 2) {
      const g = new THREE.DodecahedronGeometry(0.42, 0); tr(g, x - cx, 0.25, y - cy, Math.random(), Math.random() * 3, 0); g.scale(1, 0.85, 1); rocks.push(g);
      rocks.push(tr(new THREE.DodecahedronGeometry(0.2, 0), x - cx + 0.28, 0.1, y - cy - 0.22, 1, 2, 0));
    }
    if (rocks.length) { const rm = new THREE.Mesh(merge(rocks), this.m.rock); rm.castShadow = !this.lo; rm.receiveShadow = true; G.add(rm); }
    // shrines: a gold-rimmed plate with a socket for the crown
    const pl = [];
    for (const s of b.shrines) { pl.push(tr(new THREE.CylinderGeometry(0.44, 0.46, 0.06, 24), s.x - cx, 0.03, s.y - cy)); pl.push(tr(new THREE.TorusGeometry(0.4, 0.035, 6, 28), s.x - cx, 0.07, s.y - cy, Math.PI / 2)); }
    const plm = new THREE.Mesh(merge(pl), this.m.gold); plm.receiveShadow = true; G.add(plm);
    // the island under the board: follow its outline with a slab per row (merged)
    const slab = [], rim = [];
    for (let y = 0; y < H; y++) {
      let x0 = -1, x1 = -1; for (let x = 0; x < W; x++) if (b.kind[y * W + x]) { if (x0 < 0) x0 = x; x1 = x; }
      if (x0 < 0) continue;
      slab.push(tr(new THREE.BoxGeometry(x1 - x0 + 1.5, 0.5, 1.02), (x0 + x1) / 2 - cx, -0.42, y - cy));
    }
    const sm = new THREE.Mesh(merge(slab), this.m.slab); sm.receiveShadow = true; G.add(sm);
    // merlons around the edge (cells with an empty neighbour)
    for (const [x, y] of cells) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; const out = nx < 0 || ny < 0 || nx >= W || ny >= H || b.kind[ny * W + nx] === 0;
      if (out) rim.push(tr(new RoundedBoxGeometry(dx ? 0.22 : 0.5, 0.28, dx ? 0.5 : 0.22, 1, 0.05), x - cx + dx * 0.6, 0.02, y - cy + dy * 0.6));
    }
    const rw = new THREE.Mesh(merge(rim), this.m.stone); rw.castShadow = !this.lo; rw.receiveShadow = true; G.add(rw);
    const R = Math.max(W, H) / 2;
    const under = new THREE.CylinderGeometry(1, 0.25, 1, 9, 4);
    { const p = under.attributes.position; for (let i = 0; i < p.count; i++) { const yv = p.getY(i); if (yv < 0.49) { p.setX(i, p.getX(i) * (0.85 + Math.random() * 0.3)); p.setZ(i, p.getZ(i) * (0.85 + Math.random() * 0.3)); p.setY(i, yv + (Math.random() - 0.5) * 0.12); } } under.computeVertexNormals(); }
    const uk = new THREE.Mesh(under, this.m.rock); uk.scale.set(b.n === 2 ? W / 2 : R, 4.5, b.n === 2 ? H / 2 : R); uk.position.y = -2.9; G.add(uk);
    // overlay: one quad per board square
    const og = new THREE.PlaneGeometry(0.94, 0.94); og.rotateX(-Math.PI / 2);
    const ig = new THREE.InstancedBufferGeometry(); ig.index = og.index; ig.setAttribute('position', og.attributes.position); ig.setAttribute('uv', og.attributes.uv);
    const ovCol = new Float32Array(W * H * 4), ovCap = new Float32Array(W * H * 4), ovSty = new Float32Array(W * H), off = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; off[i * 3] = x - cx; off[i * 3 + 1] = 0.006; off[i * 3 + 2] = y - cy; }
    ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
    ig.setAttribute('aCol', new THREE.InstancedBufferAttribute(ovCol, 4));
    ig.setAttribute('aSty', new THREE.InstancedBufferAttribute(ovSty, 1));
    ig.setAttribute('aCap', new THREE.InstancedBufferAttribute(ovCap, 4));
    ig.instanceCount = W * H;
    const ov = new THREE.Mesh(ig, this.ovMat); ov.frustumCulled = false; ov.renderOrder = 2; G.add(ov);
    // thrones (one per seat), each facing the middle
    const thrones = b.thrones.map((t, s) => {
      const g = new THREE.Group(), inner = new THREE.Group();
      const bd = new THREE.Mesh(this.tgeo.body, this.m.team[s]), gd = new THREE.Mesh(this.tgeo.gold, this.m.gold), cu = new THREE.Mesh(this.tgeo.cushion, this.m.cape[s]);
      for (const m of [bd, gd, cu]) { m.castShadow = !this.lo; inner.add(m); }
      g.add(inner); g.position.set(t.x - cx, 0, t.y - cy);
      inner.rotation.y = Math.atan2(cx - t.x, cy - t.y); // seat's front (+z) toward the centre
      // the danger flag: the king runs it up when enemies close in (black), red when a breach is on
      const flag = new THREE.Group(); flag.position.set(0.5, 0, -0.33); inner.add(flag);
      const pole = new THREE.Mesh(this.flagPole || (this.flagPole = new THREE.CylinderGeometry(0.03, 0.03, 2.9, 6).translate(0, 1.45, 0)), this.m.gold); flag.add(pole);
      const cloth = new THREE.Mesh(this.flagCloth || (this.flagCloth = new THREE.PlaneGeometry(0.75, 0.46, 6, 1).translate(0.375, 0, 0)), this.m.flagBlack); cloth.position.y = 0.5; flag.add(cloth);
      flag.visible = false;
      g.userData = { inner, body: bd, hit: 0, dead: 0, side: s, flag, cloth, up: 0 };
      G.add(g); return g;
    });
    const B = { G, ov, ovCol, ovCap, ovSty, cur: new Float32Array(W * H * 4), flash: new Float32Array(W * H), thrones, W, H, cx, cy, R };
    this.boards[key] = B;
    return B;
  }
  buildPools() {
    const rg = new THREE.RingGeometry(0.28, 0.42, 24); rg.rotateX(-Math.PI / 2);
    this.rings = []; this.ringI = 0;
    for (let k = 0; k < 60; k++) { const m = new THREE.Mesh(rg, this.m.ring[0]); m.visible = false; m.userData.t = 0; this.world.add(m); this.rings.push(m); }
    // arrows: a shaft and a head, pointing along +x
    const bg = mergeGeometries([clean(tr(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 6), -0.12, 0, 0, 0, 0, Math.PI / 2)), clean(tr(new THREE.ConeGeometry(0.08, 0.2, 6), 0.2, 0, 0, 0, 0, -Math.PI / 2))]);
    this.bolts = []; this.boltI = 0;
    for (let k = 0; k < 40; k++) { const m = new THREE.Mesh(bg, this.m.bolt[0]); m.visible = false; m.userData = { t: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), dur: 0.2 }; this.world.add(m); this.bolts.push(m); }
    // catapult boulders fly in a high arc
    const rk = new THREE.IcosahedronGeometry(0.2, 0);
    this.boulders = []; this.boulderI = 0;
    for (let k = 0; k < 12; k++) { const m = new THREE.Mesh(rk, this.m.boulder); m.castShadow = !this.lo; m.visible = false; m.userData = { t: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), dur: 0.5 }; this.world.add(m); this.boulders.push(m); }
    // fight tethers: a team-coloured ribbon on the ground from every fighting piece to what it is hitting
    const tg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    this.teth = new THREE.InstancedMesh(tg, this.m.tether, 200); this.teth.frustumCulled = false; this.teth.renderOrder = 3;
    { const z0 = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < 200; i++) { this.teth.setMatrixAt(i, z0); this.teth.setColorAt(i, new THREE.Color(1, 1, 1)); } }
    this.world.add(this.teth);
    const hs = new THREE.Shape(); hs.moveTo(0, -0.2); hs.lineTo(0.32, 0); hs.lineTo(0, 0.2); hs.closePath();
    const hg = new THREE.ShapeGeometry(hs).rotateX(-Math.PI / 2).translate(-0.32, 0, 0);
    this.tethH = new THREE.InstancedMesh(hg, this.m.tether, 200); this.tethH.frustumCulled = false; this.tethH.renderOrder = 3;
    { const z0 = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < 200; i++) { this.tethH.setMatrixAt(i, z0); this.tethH.setColorAt(i, new THREE.Color(1, 1, 1)); } }
    this.world.add(this.tethH); this._tc = new THREE.Color(); this._white = new THREE.Color(0xffffff);
    this.floats = []; // damage numbers
    this.roleTxt = {};
    this.kegs = []; for (let k = 0; k < 10; k++) { const g = this.makePiece('keg', 0); g.visible = false; this.world.add(g); this.kegs.push(g); }
    this.ghosts = {};
    const bc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.45, 7, 16, 1, true), this.m.beacon); bc.position.y = 3.5; this.beacon = bc; this.world.add(bc);
    const nb = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.4, 5, 16, 1, true), this.m.beacon); nb.position.y = 2.5; this.nextBeacon = nb; this.world.add(nb);
    // facing arrows shown around a piece you are turning
    const ag = new THREE.ConeGeometry(0.16, 0.36, 3); ag.rotateZ(-Math.PI / 2); ag.translate(0.7, 0.25, 0);
    this.arrows = []; for (let k = 0; k < 8; k++) { const a = new THREE.Mesh(ag, this.m.ring[9]); a.rotation.y = yawOf(k); a.visible = false; this.world.add(a); this.arrows.push(a); }
    // walk chevrons: every marcher shows a team-coloured arrow on the square it will step to next
    const sh = new THREE.Shape(); sh.moveTo(-0.24, -0.32); sh.lineTo(0.1, 0); sh.lineTo(-0.24, 0.32); sh.lineTo(-0.07, 0.32); sh.lineTo(0.28, 0); sh.lineTo(-0.07, -0.32); sh.closePath();
    const cg = new THREE.ShapeGeometry(sh); cg.rotateX(-Math.PI / 2);
    this.chev = new THREE.InstancedMesh(cg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }), 160);
    this.chev.frustumCulled = false; this.chev.renderOrder = 2;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < 160; i++) { this.chev.setMatrixAt(i, zero); this.chev.setColorAt(i, new THREE.Color(1, 1, 1)); }
    this.world.add(this.chev); this._cm = new THREE.Matrix4(); this._cq = new THREE.Quaternion(); this._cv = new THREE.Vector3(); this._cs = new THREE.Vector3(); this._cy = new THREE.Vector3(0, 1, 0); this._cc = new THREE.Color();
  }
  setInsets(top, bottom, right = 0) { const o = this.insets || {}; if (o.top === top && o.bottom === bottom && o.right === right) return; this.insets = { top, bottom, right }; this.resize(); }
  resize() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    this.r.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const dpr = Math.min(2, devicePixelRatio || 1); this.lbl.width = Math.round(w * dpr); this.lbl.height = Math.round(h * dpr); this.lblS = dpr;
    this.portrait = h > w * 1.1;
    this.frame();
  }
  // fit the (rotated) board between the HUD bars: project its outline and solve for distance + pan
  frame() {
    const B = this.B; if (!B) return;
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    const ins = this.insets || { top: 0, bottom: 0, right: 0 };
    // safe area in NDC
    const sx0 = -1 + 16 / w * 2, sx1 = 1 - ((ins.right || 0) + 16) / w * 2;
    const sy1 = 1 - (ins.top + 8) / h * 2, sy0 = -1 + (ins.bottom + 8) / h * 2;
    if (!this._pts || this._ptsB !== B) {
      this._ptsB = B; const pts = [];
      const mb = this.mb || null;
      for (let y = 0; y < B.H; y++) for (let x = 0; x < B.W; x++) {
        if (mb && mb.kind[y * B.W + x] === 0) continue;
        const edge = x === 0 || y === 0 || x === B.W - 1 || y === B.H - 1 || !mb || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx < 0 || ny < 0 || nx >= B.W || ny >= B.H || mb.kind[ny * B.W + nx] === 0; });
        if (edge) for (const [ox, oz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) pts.push(new THREE.Vector3(x - B.cx + ox, 0, y - B.cy + oz));
      }
      for (const t of B.thrones) if (t.visible) pts.push(new THREE.Vector3(t.position.x, 2.7, t.position.z));
      this._pts = pts;
    }
    const cam = this.camera, v = new THREE.Vector3();
    const tilt = this.matchN > 2 ? [0.9, 0.44] : [0.82, 0.56];
    this.camTilt = tilt;
    let d = this.camDist || 20, px = 0, pz = 0;
    const place = () => { cam.position.set(px, d * tilt[0], pz + d * tilt[1]); cam.lookAt(px, 0, pz); cam.updateMatrixWorld(); };
    const bbox = () => {
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of this._pts) { v.copy(p).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rot).project(cam); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      return [x0, x1, y0, y1];
    };
    for (let it = 0; it < 6; it++) {
      place(); const [x0, x1, y0, y1] = bbox();
      const k = Math.max((x1 - x0) / (sx1 - sx0), (y1 - y0) / (sy1 - sy0));
      d *= 0.35 + 0.65 * k;
      place(); const [a0, a1, b0, b1] = bbox();
      // pan so the board's box is centred in the safe area (world units per NDC ~ d * tan(fov/2))
      const T = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * d;
      px += (((a0 + a1) / 2) - ((sx0 + sx1) / 2)) * T * cam.aspect * 0.9;
      pz -= (((b0 + b1) / 2) - ((sy0 + sy1) / 2)) * T * 1.2;
    }
    this.camDist = d; this.camPan = [px, pz];
  }
  // ---------------------------------------------------------------- objects
  makePiece(kind, side, ghost = false) {
    const G = this.geo[kind], g = new THREE.Group();
    const body = new THREE.Mesh(G.body, ghost ? this.m.ghost[side] : this.m.kind[kind]); body.castShadow = !this.lo && !ghost;
    const gold = new THREE.Mesh(G.gold, ghost ? this.m.ghost[side] : this.m.gold); gold.castShadow = !this.lo && !ghost;
    const team = new THREE.Mesh(G.team, ghost ? this.m.ghost[side] : this.m.team[side]); team.castShadow = !this.lo && !ghost;
    const inner = new THREE.Group(); inner.add(body, gold, team); g.add(inner);
    // long weapons are their own part: held up at rest, brought down level exactly when the strike lands
    let wpn = null; if (G.wpn) { wpn = new THREE.Mesh(G.wpn, ghost ? this.m.ghost[side] : this.m.gold); wpn.castShadow = !this.lo && !ghost; wpn.position.set(G.piv[0], G.piv[1], G.piv[2]); wpn.rotation.z = ghost ? 0 : G.rest; wpn.userData = { rest: G.rest, px: G.piv[0] }; inner.add(wpn); }
    if (!ghost) {
      const blob = new THREE.Mesh(this.blobG || (this.blobG = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2)), this.m.blob); blob.position.y = 0.012;
      const ice = new THREE.Mesh(this.iceG || (this.iceG = new RoundedBoxGeometry(0.8, 1.2, 0.8, 2, 0.1).translate(0, 0.6, 0)), this.m.ice); ice.visible = false;
      g.add(blob, ice); g.userData = { inner, ice, body, gold, team, wpn, kind, side };
    } else g.userData = { inner, kind, side };
    return g;
  }
  ghost(kind, side) {
    const k = kind + side; if (!this.ghosts[k]) { const g = this.makePiece(kind, side, true); g.visible = false; g.traverse((o) => { o.renderOrder = 6; }); this.world.add(g); this.ghosts[k] = g; } // drawn after the floor colours, or a filled square paints over it
    return this.ghosts[k];
  }
  makeCrown() {
    const g = new THREE.Group();
    const a = new THREE.Mesh(this.cgeo.gold, this.m.gold), b = new THREE.Mesh(this.cgeo.gems, this.m.gem);
    a.castShadow = !this.lo; g.add(a, b);
    // outer group tilts toward the camera (so the crown reads as a crown from above, not a ring); inner spins
    const o = new THREE.Group(); o.add(g); o.scale.setScalar(1.6); o.rotation.order = 'YXZ';
    o.userData = { k: -9, fly: 1, from: new THREE.Vector3(), spin: g };
    return o;
  }
  gx(x) { return x - this.B.cx; }
  gz(y) { return y - this.B.cy; }

  // ---------------------------------------------------------------- match setup
  // localSeats: seats played on this screen; the first one is turned to face the camera
  setMatch(m, localSeats = []) {
    const B = this.boardFor(m.b); this.mb = m.b; this._pts = null;
    if (this.B !== B) { if (this.B) this.world.remove(this.B.G); this.B = B; this.world.add(B.G); } this.resetZoom();
    for (const e of this.ents.values()) this.world.remove(e);
    this.ents.clear(); this.floats.length = 0; this.says = {}; this.later = []; this.mNow = m;
    this.local = localSeats; this.attract = false;
    B.cur.fill(0); B.flash.fill(0); if (B.prevOwn) B.prevOwn.fill(-1); B.ovCol.fill(0);
    for (const t of B.thrones) { const d = t.userData; d.dead = 0; d.inner.rotation.x = 0; d.inner.position.y = 0; d.body.material = this.m.team[d.side]; t.visible = d.side < m.n; }
    for (const g of Object.values(this.ghosts)) g.visible = false;
    this.crown.userData.k = -9;
    // turn the board so the local seat sits nearest the camera (2 seats: on the left in landscape)
    const me = localSeats.length === 1 ? localSeats[0] : (localSeats.length ? localSeats[0] : 0);
    const t = m.b.thrones[me]; const vx = t.x - B.cx, vz = t.y - B.cy;
    const a = Math.atan2(vx, vz);
    // 2 players: you at the bottom, rival at the top (upright) wherever the screen is tall enough for it;
    // sideways (you left, rival right) only on a short wide screen such as a phone on its side. this.board2 = 'up' | 'side' forces one.
    const vh = this.container.clientHeight || innerHeight;
    this.upright2 = this.board2 === 'up' || (this.board2 !== 'side' && (this.portrait || vh >= 680));
    const want = m.n === 2 && !this.upright2 ? -Math.PI / 2 : 0;
    const step = m.n === 2 || m.n === 4 ? Math.PI / 2 : Math.PI / 4;
    this.rot = Math.round((want - a) / step) * step;
    this.rotNow = this.rot; this.world.rotation.y = this.rot; this.matchN = m.n; this.attract = false;
    const sc = this.sun.shadow.camera; const r = B.R + 1.5; Object.assign(sc, { left: -r, right: r, top: r, bottom: -r }); sc.updateProjectionMatrix();
    this.frame();
  }
  // Compile every shader now (loading screen) so nothing hitches mid-match in Safari.
  warmUp(boards = []) {
    for (const b of boards) { const B = this.boardFor(b); B.G.position.y = -60; this.world.add(B.G); }
    const tmp = [];
    for (const k of KINDS) for (let s = 0; s < TEAM.length; s++) { const p = this.makePiece(k, s); p.userData.ice.visible = true; p.position.set(-40 + s, 0, -40); tmp.push(p); this.ghost(k, s).visible = true; }
    for (const m of [...this.rings.slice(0, 10), ...this.bolts.slice(0, 6), ...this.arrows, this.boulders[0]]) m.visible = true;
    this.rings.slice(0, 10).forEach((m, i) => { m.material = this.m.ring[i]; });
    this.bolts.slice(0, 6).forEach((m, i) => { m.material = this.m.bolt[i]; });
    const ruin = new THREE.Mesh(this.tgeo.body, this.m.ruin); tmp.push(ruin);
    for (const o of tmp) this.world.add(o);
    this.sparks.emit(0, -20, 0, 0xffffff, 2);
    try { this.r.compile(this.scene, this.camera); } catch (e) { /* older three */ }
    this.r.render(this.scene, this.camera);
    for (const o of tmp) this.world.remove(o);
    for (const b of boards) { const B = this.boardFor(b); this.world.remove(B.G); B.G.position.y = 0; }
    if (this.B) this.world.add(this.B.G);
    for (const m of [...this.rings, ...this.bolts, ...this.arrows, ...this.boulders]) m.visible = false;
    for (const g of Object.values(this.ghosts)) g.visible = false;
  }

  // ---------------------------------------------------------------- effects
  ring(x, z, c, scale = 1, life = 0.45, y = 0.03) {
    const m = this.rings[this.ringI]; this.ringI = (this.ringI + 1) % this.rings.length;
    m.material = this.m.ring[c]; m.position.set(x, y, z); m.visible = true; m.userData.t = life; m.userData.life = life; m.userData.s = scale; m.scale.setScalar(scale * 0.4);
  }
  bolt(a, b, side, dur = 0.22) {
    const m = this.bolts[this.boltI]; this.boltI = (this.boltI + 1) % this.bolts.length;
    m.material = this.m.bolt[side]; m.userData.a.copy(a); m.userData.b.copy(b); m.userData.t = 0; m.userData.dur = dur; m.visible = true; m.position.copy(a);
    m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  }
  boulder(a, b, dur = 0.55) {
    const m = this.boulders[this.boulderI]; this.boulderI = (this.boulderI + 1) % this.boulders.length;
    m.userData.a.copy(a); m.userData.b.copy(b); m.userData.t = 0; m.userData.dur = dur; m.visible = true; m.position.copy(a);
  }
  // a damage number rising off a piece, in the attacker's colour
  // a king's speech bubble (a few words, a few seconds) and a piece's shout when it lands
  say(side, txt) { (this.says || (this.says = {}))[side] = { txt, t0: this.time }; }
  bark(id, h, txt) { const e = this.ents.get(id); if (!e) return; if (this.floats.length > 60) this.floats.shift(); this.floats.push({ id, x: e.position.x, z: e.position.z, h: h * 1.16 + 1.25, txt, css: '#fff', bark: true, t: -0.15 }); }
  float(id, h, txt, css, big = false, delay = 0) { const e = this.ents.get(id); if (!e) return; if (this.floats.length > 60) this.floats.shift(); this.floats.push({ id, x: e.position.x, z: e.position.z, h: h * 1.16 + 0.75, txt, css, big, t: -delay }); }
  shake(a) { this.shakeA = Math.max(this.shakeA, a * (this.shakeScale ?? 1)); }
  flashTiles(x, y, r, color) {
    const B = this.B; if (!B) return; const c = new THREE.Color(color);
    for (let ty = y - r; ty <= y + r; ty++) for (let tx = x - r; tx <= x + r; tx++) {
      if (tx < 0 || ty < 0 || tx >= B.W || ty >= B.H) continue; const i = ty * B.W + tx;
      B.flash[i] = 1; B.cur[i * 4] = c.r; B.cur[i * 4 + 1] = c.g; B.cur[i * 4 + 2] = c.b;
    }
  }
  entPos(id) { const e = this.ents.get(id); return e ? e.position : null; }
  onEvent(e, m) {
    const B = this.B; if (!B) return;
    switch (e.e) {
      case 'spawn': { const x = this.gx(e.x), z = this.gz(e.y); this.ring(x, z, e.side, 2, 0.5); this.sparks.emit(x, 0.2, z, TEAM[e.side].hex, 14, 1.8, 1.6, 0.1, 0.5); break; }
      case 'hit': {
        const a = this.ents.get(e.id); if (!a) break;
        const tp = e.to ? this.entPos(e.to) : (e.throne != null ? B.thrones[e.throne].position : null);
        if (!tp) break;
        const card = a.userData.kind; const late = e.late || 0; // late: a Hopper's landing strike shows when the jump ends
        a.userData.atk = 1 + late * 2.4; a.userData.punch = e.big ? 1.6 : 1;
        a.userData.pdx = tp.x - a.position.x; a.userData.pdz = tp.z - a.position.z;
        if (e.big && card !== 'catapult') { if (late) (this.later || (this.later = [])).push({ at: this.time + late, shake: 0.09, m }); else this.shake(0.09); } // a charge, a stab, a Ram blow or a landing lands with a thump
        if (card === 'catapult') { for (const [id, o] of this.ents) if (id !== e.to && o.userData.side !== a.userData.side && Math.hypot(o.position.x - tp.x, o.position.z - tp.z) < 1.6) { o.userData.hurtIn = 0.5; o.userData.hitBy = a.userData.side; o.userData.hitDelay = 0.5; } }
        if (card === 'catapult') { if (!e.splash) this.boulder(new THREE.Vector3(a.position.x, 0.9, a.position.z), new THREE.Vector3(tp.x, 0.3, tp.z), 0.5); }
        else if (card === 'archer') this.bolt(new THREE.Vector3(a.position.x, 0.6, a.position.z), new THREE.Vector3(tp.x, 0.5, tp.z), a.userData.side, 0.12 + 0.05 * Math.hypot(a.userData.pdx, a.userData.pdz));
        else this.sparks.emit(tp.x - a.userData.pdx * 0.2, 0.5, tp.z - a.userData.pdz * 0.2, card === 'ram' ? 0xffc83d : 0xffffff, card === 'champion' || card === 'ram' ? 12 : 7, 1.6, 1.4, 0.09, 0.35);
        if (e.to) { const t = this.ents.get(e.to); if (t) { if (card !== 'catapult' && card !== 'archer') this.ring(tp.x, tp.z, this.RING.white, 1.5, 0.3, 0.6); const fly = card === 'catapult' ? 0.5 : card === 'archer' ? 0.12 + 0.05 * Math.hypot(a.userData.pdx, a.userData.pdz) : late; if (fly) t.userData.hurtIn = fly; else t.userData.hurt = 1; t.userData.hitBy = a.userData.side; t.userData.hitDelay = fly; t.userData.big = e.big; if (e.flank) this.float(e.to, (PIECE_H[t.userData.kind] || 1) * 1.25 + 0.45, 'FLANK +' + RULES.flank, '#ffc83d', false, t.userData.hitDelay); } }
        else { B.thrones[e.throne].userData.hit = 1; this.shake(0.12); }
        break;
      }
      case 'sweep': { const p = this.entPos(e.id); if (p) { this.ring(p.x, p.z, this.RING.gold, 3.1, 0.32, 0.8); for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4; this.sparks.emit(p.x + Math.cos(an) * 1.0, 0.55, p.z + Math.sin(an) * 1.0, 0xffe08a, 3, 1.4, 0.8, 0.08, 0.28); } const a = this.ents.get(e.id); if (a) { a.userData.spin = 1; for (const [, o] of this.ents) if (o.userData.side !== a.userData.side && Math.hypot(o.position.x - p.x, o.position.z - p.z) < 1.6) { o.userData.hurt = 1; o.userData.hitBy = a.userData.side; } } } break; }
      case 'thShot': {
        const t = B.thrones[e.side], tp = this.entPos(e.to);
        if (t && tp) this.bolt(new THREE.Vector3(t.position.x, 1.9, t.position.z), new THREE.Vector3(tp.x, 0.5, tp.z), e.side);
        const u = this.ents.get(e.to); if (u) { u.userData.hurtIn = 0.22; u.userData.hitBy = e.side; u.userData.hitDelay = 0.22; }
        break;
      }
      case 'die': { const x = this.gx(e.x), z = this.gz(e.y); this.sparks.emit(x, 0.45, z, TEAM[e.side].hex, 24, 2.6, 2.2, 0.12, 0.6); this.sparks.emit(x, 0.45, z, 0xffffff, 8, 2, 2, 0.09, 0.4); break; }
      case 'turn': { const p = this.entPos(e.id); if (p) this.ring(p.x, p.z, e.side, 1.5, 0.35); break; }
      case 'shrine': {
        const s = m.b.shrines[e.k]; const x = this.gx(s.x), z = this.gz(s.y);
        if (e.side >= 0) { this.ring(x, z, e.side, 2.6, 0.6); this.sparks.emit(x, 0.4, z, TEAM[e.side].hex, 18, 2, 2, 0.12, 0.6); }
        break;
      }
      case 'crown': { const s = m.b.shrines[e.k]; const x = this.gx(s.x), z = this.gz(s.y); this.ring(x, z, this.RING.gold, 3.4, 0.9); this.sparks.emit(x, 1.4, z, GOLD, 40, 3, 2, 0.14, 0.9); break; }
      case 'throneHit': { const t = B.thrones[e.side]; t.userData.hit = 1; this.sparks.emit(t.position.x, 1.2, t.position.z, 0xffffff, 10, 2.5, 2, 0.1, 0.4); break; }
      case 'out': { const t = B.thrones[e.side]; t.userData.dead = 0.001; t.userData.body.material = this.m.ruin; this.sparks.emit(t.position.x, 1, t.position.z, TEAM[e.side].hex, 120, 5, 5, 0.2, 1.2); this.ring(t.position.x, t.position.z, e.side, 6, 0.9); this.shake(0.6); break; }
      case 'keg': this.flashTiles(e.x, e.y, 1, 0xff8a1c); break;
      case 'shove': { const x = this.gx(e.x), z = this.gz(e.y); this.ring(x, z, this.RING.white, 5, 0.5); this.sparks.emit(x, 0.4, z, 0xffffff, 30, 4.2, 1.2, 0.12, 0.5); this.flashTiles(e.x, e.y, 1, 0xffffff); this.shake(0.15); break; }
      case 'breach': { const t = B.thrones[e.side]; if (t) { this.ring(t.position.x, t.position.z, this.RING.orange, 4, 0.7); this.sparks.emit(t.position.x, 2.4, t.position.z, 0xff2a3d, 20, 2, 2, 0.12, 0.6); } break; }
      case 'shield': { const x = this.gx(e.x), z = this.gz(e.y); this.ring(x, z, this.RING.white, 1.3, 0.3); break; }
      case 'push': { const p = this.entPos(e.id); if (p) this.sparks.emit(p.x, 0.3, p.z, 0xffffff, 10, 2.4, 1.2, 0.08, 0.35); break; }
      case 'boom': { const x = this.gx(e.x), z = this.gz(e.y); if (e.small && !e.landed) { (this.later || (this.later = [])).push({ at: this.time + 0.5, e: Object.assign({}, e, { landed: 1 }), m }); break; } if (e.small) { this.ring(x, z, this.RING.orange, 3.6, 0.45); this.sparks.emit(x, 0.4, z, 0xd9b38c, 26, 3, 2.4, 0.16, 0.6); this.flashTiles(e.x, e.y, 1, 0xffb020); this.shake(0.12); break; } this.ring(x, z, this.RING.orange, 5.2, 0.6); this.sparks.emit(x, 0.5, z, 0xffb020, 50, 4.5, 3.2, 0.2, 0.7); this.sparks.emit(x, 0.5, z, 0x5a4a6a, 20, 2, 2.5, 0.25, 0.9); this.flashTiles(e.x, e.y, 1, 0xffb020); this.shake(0.35); break; }
      case 'frost': { const x = this.gx(e.x), z = this.gz(e.y); this.ring(x, z, this.RING.ice, 6.5, 0.7); this.sparks.emit(x, 0.6, z, 0xbfe9ff, 40, 3.5, 1.5, 0.14, 0.8); this.flashTiles(e.x, e.y, 1, 0x9fdcff); break; }
    }
  }

  // screen point -> board square (or null); fx/fy are the exact (fractional) board coordinates
  // zoom in on the board (pinch, Control-scroll, the +/- buttons): 1 = the whole board, up to 2x
  groundAt(px, py) {
    const rect = this.r.domElement.getBoundingClientRect();
    const v = new THREE.Vector2((px - rect.left) / rect.width * 2 - 1, -((py - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const p = new THREE.Vector3(); return this.ray.ray.intersectPlane(this.plane, p) ? p : null;
  }
  zoomBy(f, px, py) {
    const z0 = this.zoom || 1, z1 = Math.max(1, Math.min(2.0, z0 * f)); if (z1 === z0) return;
    const zp = this.zoomPan || [0, 0];
    const p = px != null ? this.groundAt(px, py) : null;
    if (p) { // keep the point under the fingers/cursor where it is
      const [cx, cz] = [(this.camPan || [0, 0])[0] + zp[0], (this.camPan || [0, 0])[1] + zp[1]];
      const k = 1 - z0 / z1; zp[0] += (p.x - cx) * k; zp[1] += (p.z - cz) * k;
    }
    this.zoom = z1; this.zoomPan = zp; this.clampPan();
  }
  panBy(dx, dz) { if ((this.zoom || 1) <= 1) return; const zp = this.zoomPan || [0, 0]; zp[0] += dx; zp[1] += dz; this.zoomPan = zp; this.clampPan(); }
  clampPan() {
    const B = this.B; if (!B) return; const z = this.zoom || 1, zp = this.zoomPan || [0, 0];
    const lx = B.W / 2 * (1 - 1 / z) + 0.5, lz = B.H / 2 * (1 - 1 / z) + 0.5, L = Math.max(lx, lz);
    zp[0] = Math.max(-L, Math.min(L, zp[0])); zp[1] = Math.max(-L, Math.min(L, zp[1]));
    if (z <= 1) { zp[0] = 0; zp[1] = 0; }
  }
  resetZoom() { this.zoom = 1; this.zoomPan = [0, 0]; }
  tileAt(px, py) {
    const B = this.B; if (!B) return null;
    const rect = this.r.domElement.getBoundingClientRect();
    const v = new THREE.Vector2((px - rect.left) / rect.width * 2 - 1, -((py - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const p = new THREE.Vector3(); if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    this.world.worldToLocal(p);
    const fx = p.x + B.cx, fy = p.z + B.cy;
    const x = Math.round(fx), y = Math.round(fy);
    if (x < 0 || y < 0 || x >= B.W || y >= B.H || !this.mb || this.mb.kind[y * B.W + x] === 0) return null;
    return { x, y, fx, fy };
  }

  // ---------------------------------------------------------------- per frame
  // ui.cursors: [{ side, x, y, card, f, ok }] pieces being placed; ui.turn: { id, f } a piece being turned;
  // ui.hover: unit id under the pointer
  update(m, dt, ui = {}) {
    this.time += dt;
    const t = this.time;
    this.ovMat.uniforms.uT.value = t;
    const B = this.B;
    if (m && B) {
      this.mb = m.b;
      this.syncMatch(m, dt);
      this.paint(m, dt, ui);
    }
    for (const r of this.rings) if (r.visible) { r.userData.t -= dt; const k = 1 - r.userData.t / r.userData.life; r.scale.setScalar(r.userData.s * (0.4 + k * 0.9)); if (r.userData.t <= 0) r.visible = false; }
    for (const b of this.bolts) if (b.visible) { const u = b.userData; u.t += dt / u.dur; if (u.t >= 1) { b.visible = false; this.sparks.emit(u.b.x, u.b.y, u.b.z, 0xffffff, 5, 1.4, 1.2, 0.08, 0.3); continue; } b.position.lerpVectors(u.a, u.b, u.t); b.position.y += Math.sin(u.t * Math.PI) * 0.35; }
    for (const b of this.boulders) if (b.visible) { const u = b.userData; u.t += dt / u.dur; if (u.t >= 1) { b.visible = false; this.sparks.emit(u.b.x, 0.3, u.b.z, 0xd9b38c, 12, 2.2, 1.8, 0.12, 0.45); continue; } b.position.lerpVectors(u.a, u.b, u.t); b.position.y += Math.sin(u.t * Math.PI) * 2.2; b.rotation.x += dt * 9; b.rotation.z += dt * 7; }
    if (this.later && this.later.length) { const due = this.later.filter((q) => q.at <= this.time); if (due.length) { this.later = this.later.filter((q) => q.at > this.time); for (const q of due) if (q.m === this.mNow) { if (q.shake) this.shake(q.shake); else this.onEvent(q.e, q.m); } } }
    for (const f of this.floats) { f.t += dt; const e = this.ents.get(f.id); if (e) { f.x = e.position.x; f.z = e.position.z; } } while (this.floats.length && this.floats[0].t > 1.1) this.floats.shift();
    this.sparks.update(dt);
    this.clouds.rotation.y = t * 0.004;
    const cam = this.camera;
    if (this.artCam) { /* card art */ }
    else if (this.attract) {
      const a = t * 0.05; const d = (this.camDist || 20) * 0.95;
      cam.position.set(Math.sin(a) * d * 0.55, d * 0.62, Math.cos(a) * d * 0.72);
      cam.lookAt(0, -0.4, 0);
    } else {
      const z = this.zoom || 1, zp = this.zoomPan || [0, 0];
      const d = this.camDist / z, [px0, pz0] = this.camPan || [0, 0], tl = this.camTilt || [0.82, 0.56];
      const px = px0 + zp[0], pz = pz0 + zp[1];
      cam.position.set(px, d * tl[0], pz + d * tl[1]); cam.lookAt(px, 0, pz);
    }
    if (this.shakeA > 0.001) { cam.position.x += (Math.random() - 0.5) * this.shakeA; cam.position.y += (Math.random() - 0.5) * this.shakeA; this.shakeA *= Math.pow(0.0015, dt); }
    this.r.render(this.scene, cam);
    this.drawLabels(m, ui);
  }
  // territory, previews and flashes on the tile overlay
  paint(m, dt, ui) {
    const B = this.B, W = B.W, H = B.H, cur = B.cur, col = B.ovCol, sty = B.ovSty, fl = B.flash, cap = B.ovCap;
    const k = 1 - Math.exp(-dt * 7);
    const c3 = this._c3 || (this._c3 = new THREE.Color());
    const po = B.prevOwn || (B.prevOwn = new Int8Array(W * H).fill(-1));
    for (let i = 0; i < W * H; i++) {
      const o = m.own[i]; let r = 0, g = 0, b = 0, a = 0, s = 0;
      if (o !== po[i]) { if (o >= 0 && m.t > 0.5) fl[i] = Math.max(fl[i], 0.7); po[i] = o; } // a square changing hands pops
      cap[i * 4 + 3] = 0;
      if (m.b.kind[i] === 1) {
        if (o >= 0) { c3.setHex(TEAM[o].hex).lerp(this._white || (this._white = new THREE.Color(1, 1, 1)), PAINT_LIFT); r = c3.r; g = c3.g; b = c3.b; a = PAINT_A; }
        else if (o === -2) {
          // contested: stripes of the current owner's colour (white if nobody), the attacker's colour growing from the middle
          const pa = m.paint ? m.paint[i] : -1; if (pa >= 0) { c3.setHex(TEAM[pa].hex); r = c3.r; g = c3.g; b = c3.b; } else { r = g = b = 0.85; }
          a = 0.9; s = 1;
          const by = m.capBy ? m.capBy[i] : -1;
          if (by >= 0 && m.cap[i] > 0) { c3.setHex(TEAM[by].hex); cap[i * 4] = c3.r; cap[i * 4 + 1] = c3.g; cap[i * 4 + 2] = c3.b; cap[i * 4 + 3] = Math.max(0.12, m.cap[i]); }
        }
      }
      if (a > 0) { cur[i * 4] += (r - cur[i * 4]) * k * 1.5; cur[i * 4 + 1] += (g - cur[i * 4 + 1]) * k * 1.5; cur[i * 4 + 2] += (b - cur[i * 4 + 2]) * k * 1.5; }
      cur[i * 4 + 3] += (a - cur[i * 4 + 3]) * k;
      if (fl[i] > 0) fl[i] = Math.max(0, fl[i] - dt * 2.2);
      col[i * 4] = cur[i * 4]; col[i * 4 + 1] = cur[i * 4 + 1]; col[i * 4 + 2] = cur[i * 4 + 2]; col[i * 4 + 3] = Math.min(1, cur[i * 4 + 3] + fl[i] * 0.6); sty[i] = s;
    }
    const over = (x, y, hex, a, s) => { if (x < 0 || y < 0 || x >= W || y >= H || m.b.kind[y * W + x] !== 1) return; const i = y * W + x; c3.setHex(hex); col[i * 4] = c3.r; col[i * 4 + 1] = c3.g; col[i * 4 + 2] = c3.b; col[i * 4 + 3] = a; sty[i] = s; cap[i * 4 + 3] = 0; };
    // kegs about to blow
    for (const s of m.spells) { const a = 0.35 + 0.3 * Math.abs(Math.sin(this.time * (6 + (1 - s.fuse) * 14))); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) over(s.x + dx, s.y + dy, 0xff8a1c, a, 1); }
    const want = new Set();
    const zone = (u, hex, a) => m.zoneOf(u, (i, x, y) => over(x, y, hex, a, 2));
    const zoneFill = (u, hex, a) => m.zoneOf(u, (i, x, y) => over(x, y, hex, a, 0));
    if (ui.hover) { const u = m.unit(ui.hover); if (u && CARDS[u.card].zone !== 'none') zone(u, 0xffffff, 1); }
    if (ui.turn) {
      const u = m.unit(ui.turn.id);
      if (u) {
        zoneFill({ x: u.x, y: u.y, f: ui.turn.f, card: u.card }, 0xfff4c2, 0.75);
        this.arrows.forEach((a, f) => { a.visible = true; a.position.set(this.gx(u.x), 0, this.gz(u.y)); a.material = f === ui.turn.f ? this.m.arrowOn[u.side] : this.m.arrowOff; a.scale.setScalar(f === ui.turn.f ? 1.9 : 1.4); });
      }
    } else if (ui.pick) {
      // the direction ring of a drop waiting for its second click
      const P = ui.pick;
      // (four: only up, down, left and right, drawn large for thumbs)
      this.arrows.forEach((a, f) => { a.visible = !P.four || f % 2 === 0; a.position.set(this.gx(P.x), 0.05, this.gz(P.y)); a.material = f === P.f ? this.m.arrowOn[P.side] : this.m.arrowOff; a.scale.setScalar((f === P.f ? 1.9 : 1.4) * (P.four ? 1.6 : 1)); });
    } else for (const a of this.arrows) a.visible = false;
    for (const cu of ui.cursors || []) {
      if (cu.x == null) continue;
      const C = CARDS[cu.card];
      if (!C) { over(cu.x, cu.y, TEAM[cu.side].hex, 0.5, 2); continue; }
      // where this card may go: a soft dotted rim over every legal square
      if (cu.showLegal) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const okk = C.kind === 'spell' ? false : m.canDropAt(cu.side, x, y);
        // your own ground is already your colour: legal squares just glow a little brighter
        if (okk) { const i = y * W + x; const k2 = 0.1 + 0.08 * Math.sin(this.time * 4); col[i * 4] += (1 - col[i * 4]) * k2; col[i * 4 + 1] += (1 - col[i * 4 + 1]) * k2; col[i * 4 + 2] += (1 - col[i * 4 + 2]) * k2; }
        // an enemy king's yard: your colour but no drops (dotted red rim)
        else if (C.kind !== 'spell' && m.inYard && m.own[y * W + x] === (m.key ? m.key[cu.side] : cu.side) && m.inYard(cu.side, x, y)) over(x, y, 0xff3355, 0.7, 2);
      }
      const bad = cu.ok === false;
      if (C.kind === 'spell') { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) over(cu.x + dx, cu.y + dy, bad ? 0xff3355 : cu.card === 'frost' ? 0x9fdcff : 0xff8a1c, 0.6, 0); continue; }
      if (!bad) zoneFill({ x: cu.x, y: cu.y, f: cu.f, card: cu.card }, 0xfff4c2, 0.75);
      over(cu.x, cu.y, bad ? 0xff3355 : TEAM[cu.side].hex, 0.8, 0);
      if (!bad) {
        const g = this.ghost(cu.card, cu.side); want.add(g); g.visible = true;
        g.position.set(this.gx(cu.x), 0.05 + Math.sin(this.time * 5) * 0.04, this.gz(cu.y)); g.userData.inner.rotation.y = yawOf(cu.f); g.userData.inner.scale.setScalar(1.25);
      }
    }
    // ui.marks (game review): whole squares filled in a colour; with `card`, a see-through copy of that piece stands on it
    { const op = (ui.marks || []).length ? 0.82 : 0.45; for (const gm of this.m.ghost) if (gm.opacity !== op) gm.opacity = op; }
    for (const mk of ui.marks || []) {
      const C = CARDS[mk.card]; const r = C && C.kind === 'spell' ? (C.r || 1) : 0; const pulse = mk.pulse ? 0.78 + 0.2 * Math.sin(this.time * 5) : 0.9;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) over(mk.x + dx, mk.y + dy, mk.hex, (mk.a || 1) * pulse, 0);
      if (C && C.kind !== 'spell') { const g = this.ghost(mk.card, mk.side); want.add(g); g.visible = true; g.position.set(this.gx(mk.x), 0.05 + Math.sin(this.time * 4) * 0.05, this.gz(mk.y)); g.userData.inner.rotation.y = yawOf(mk.f || 0); g.userData.inner.scale.setScalar(1.4); }
    }
    for (const g of Object.values(this.ghosts)) if (!want.has(g)) g.visible = false;
    B.ov.geometry.attributes.aCol.needsUpdate = true; B.ov.geometry.attributes.aSty.needsUpdate = true; B.ov.geometry.attributes.aCap.needsUpdate = true;
  }
  syncMatch(m, dt) {
    const B = this.B, t = this.time, seen = new Set();
    for (const u of m.units) {
      seen.add(u.id);
      let e = this.ents.get(u.id);
      const ease = u.mv >= 1 ? 1 : u.mv * u.mv * (3 - 2 * u.mv);
      const x = this.gx(u.px + (u.x - u.px) * ease), z = this.gz(u.py + (u.y - u.py) * ease);
      if (!e) { e = this.makePiece(u.card, u.side); e.userData.inner.rotation.y = yawOf(u.f); e.userData.born = t; this.world.add(e); this.ents.set(u.id, e); }
      const d = e.userData; const C = CARDS[u.card];
      e.position.set(x, 0, z);
      // every lost point of health pops up as a number, in the colour of whoever dealt it
      if (d.lastHp != null && u.hp < d.lastHp) { this.float(u.id, (PIECE_H[u.card] || 1) * 1.25, '-' + (d.lastHp - u.hp), d.hitBy != null ? TEAM[d.hitBy].css : '#ffffff', d.big || d.lastHp - u.hp >= 4, d.hitDelay || 0); d.hitBy = null; d.hitDelay = 0; d.big = false; }
      d.lastHp = u.hp;
      // hops arc high, steps bob
      const jump = u.mv < 1 ? Math.sin(u.mv * Math.PI) * (C.move === 'hop' ? 0.9 : 0.16) : 0;
      d.punch = Math.max(0, (d.punch || 0) - dt * 5); d.hurt = Math.max(0, (d.hurt || 0) - dt * 5);
      if (d.hurtIn > 0) { d.hurtIn -= dt; if (d.hurtIn <= 0) d.hurt = 1; } // an arrow or boulder in flight: flinch when it lands
      if (d.wpn) { // level for the first tenth of a second (the hit), then back up
        d.atk = Math.max(0, (d.atk || 0) - dt * 2.4); const pose = d.atk > 0.7 ? 1 : d.atk / 0.7; const ez = pose * pose * (3 - 2 * pose);
        d.wpn.rotation.z = d.wpn.userData.rest * (1 - ez); d.wpn.position.x = d.wpn.userData.px + ez * 0.16;
      }
      const age = t - d.born, din = Math.min(1, age / 0.3);
      d.inner.position.y = jump + (1 - din) * 2.2;
      const pl = d.punch * 0.42 / Math.max(0.5, Math.hypot(d.pdx || 0, d.pdz || 0));
      d.inner.position.x = (d.pdx || 0) * pl; d.inner.position.z = (d.pdz || 0) * pl;
      const s = PIECE_SCALE * (ROLE_SCALE[u.card] || 1);
      if (C.move === 'hop' && u.load <= 0) d.inner.position.y += 0.22 + Math.sin(t * 4 + u.id) * 0.05; // the Hopper floats: it goes over things
      const load = u.load > 0 ? 1 - u.load / RULES.load : 1;
      const breathe = u.frozen > 0 ? 0 : Math.sin(t * 3 + u.id) * 0.015;
      d.inner.scale.set(s * (1 + d.hurt * 0.12), s * (0.82 + 0.18 * load) * (1 - d.hurt * 0.14 + breathe), s * (1 + d.hurt * 0.12));
      // turn smoothly to the facing
      const want = yawOf(u.f); let dd = want - d.inner.rotation.y; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); d.inner.rotation.y += dd * Math.min(1, dt * 10);
      if (d.spin > 0) { d.spin = Math.max(0, d.spin - dt * 3); d.inner.rotation.y += dt * 3 * Math.PI * 2; } // the Champion's sweep: one full turn
      if (u.card === 'banner') d.gold.rotation.y = 0;
      d.ice.visible = u.frozen > 0;
      d.team.material = this.m.team[u.side];
      e.visible = !(C.life && u.life < 3 && Math.sin(t * 22) > 0.4);
    }
    for (const [id, e] of this.ents) if (!seen.has(id)) {
      const d = e.userData;
      if (d.dying == null && d.lastHp > 0) this.float(id, (PIECE_H[d.kind] || 1) * 1.25, '-' + d.lastHp, d.hitBy != null ? TEAM[d.hitBy].css : '#ffffff', true, d.hitDelay || 0);
      if (d.dying == null) { d.dying = 0; d.tipX = (Math.random() - 0.5) * 1.6; d.tipZ = (Math.random() - 0.5) * 1.6; }
      d.dying += dt / 0.45;
      if (d.dying >= 1) { this.world.remove(e); this.ents.delete(id); continue; }
      const k = d.dying;
      d.inner.rotation.x = d.tipX * k; d.inner.rotation.z = d.tipZ * k;
      d.inner.position.y = -k * k * 0.6; d.inner.scale.multiplyScalar(1 - dt * 2.2);
    }
    // fight tethers: who is hitting whom, in the attacker's colour, thicker on the blow
    let ti = 0;
    for (const u of m.units) {
      if (!u.tgt || ti >= 200 || u.hp <= 0) continue;
      const a = this.ents.get(u.id), b = this.ents.get(u.tgt); if (!a || !b || b.userData.dying != null) continue;
      const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z, L = Math.hypot(dx, dz); if (L < 0.4) continue;
      const w = 0.11 + 0.14 * (a.userData.punch || 0);
      this._cv.set(a.position.x + dx / L * 0.3, 0.1 + ti * 0.0005, a.position.z + dz / L * 0.3);
      this._cq.setFromAxisAngle(this._cy, -Math.atan2(dz, dx)); this._cs.set(Math.max(0.05, L - 0.6), 1, w);
      this.teth.setMatrixAt(ti, this._cm.compose(this._cv, this._cq, this._cs));
      // pale team colour so it stands out on painted ground; an arrowhead at the piece being hit
      this._tc.setStyle(TEAM[u.side].css).lerp(this._white, 0.55);
      this.teth.setColorAt(ti, this._tc);
      this._cv.set(b.position.x - dx / L * 0.3, 0.101 + ti * 0.0005, b.position.z - dz / L * 0.3); this._cs.set(1, 1, 1 + (a.userData.punch || 0) * 0.5);
      this.tethH.setMatrixAt(ti, this._cm.compose(this._cv, this._cq, this._cs)); this.tethH.setColorAt(ti, this._tc); ti++;
    }
    for (let i = ti; i < (this._tethN || 0); i++) { this.teth.setMatrixAt(i, this._cm.makeScale(0, 0, 0)); this.tethH.setMatrixAt(i, this._cm); }
    this._tethN = ti;
    for (const im of [this.teth, this.tethH]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    // walk chevrons for marchers and hoppers that are free to move (not loading, frozen, fighting or parked on a shrine)
    let ci = 0; const ph = (t * 1.4) % 1;
    for (const u of m.units) {
      const C = CARDS[u.card]; if (ci >= 160 || C.move === 'stay' || !C.move || u.hp <= 0) continue;
      const parked = (!C.noShrine && m.b.shrines.some((q) => q.x === u.x && q.y === u.y)) || u.load > 0 || u.frozen > 0 || (u.tgt && u.tgt !== 0);
      if (parked) continue;
      const e = this.ents.get(u.id); if (!e) continue;
      const dd = DIRS[u.f], far = C.move === 'hop' ? 2 : 1;
      for (let k = 0; k < far; k++) {
        const o = 0.55 + k + ph * 0.35;
        this._cv.set(e.position.x + dd[0] * o, 0.07, e.position.z + dd[1] * o);
        this._cq.setFromAxisAngle(this._cy, yawOf(u.f)); const sc = (k ? 0.8 : 1) * (1 - ph * 0.3);
        this._cs.set(sc, 1, sc);
        this.chev.setMatrixAt(ci, this._cm.compose(this._cv, this._cq, this._cs));
        this.chev.setColorAt(ci, this._cc.setStyle(TEAM[u.side].css)); ci++;
      }
    }
    for (let i = ci; i < (this._chevN || 0); i++) this.chev.setMatrixAt(i, this._cm.makeScale(0, 0, 0));
    this._chevN = ci; this.chev.instanceMatrix.needsUpdate = true; if (this.chev.instanceColor) this.chev.instanceColor.needsUpdate = true;
    this.kegs.forEach((g, i) => {
      const s = m.spells[i]; g.visible = !!s; if (!s) return;
      if (g.userData.side !== s.side) { g.userData.team.material = this.m.team[s.side]; g.userData.side = s.side; }
      g.position.set(this.gx(s.x), Math.max(0, (s.fuse - 0.35) * 12), this.gz(s.y));
      g.userData.inner.rotation.y += dt * (s.fuse < 0.35 ? 14 : 4);
      g.userData.inner.scale.setScalar(1.3 * (1 + (s.fuse < 0.3 ? 0.12 * Math.sin(t * 40) : 0)));
    });
    B.thrones.forEach((th, i) => {
      if (i >= m.n) return; const d = th.userData;
      d.hit = Math.max(0, d.hit - dt * 4);
      if (d.dead > 0) { d.dead = Math.min(1, d.dead + dt * 1.6); d.inner.rotation.x = -d.dead * 1.1; d.inner.position.y = -d.dead * 0.35; }
      else d.inner.position.x = Math.sin(t * 60) * 0.04 * d.hit;
      // danger: red while a breach bar fills, black while an enemy fighting piece is in the king's yard
      const p = m.p[i]; let lvl = 0;
      if (!p.out) {
        if (p.breach > 0) lvl = 2;
        else { const tt = m.b.thrones[i]; for (const u of m.units) if (u.hp > 0 && (m.key ? m.key[u.side] !== m.key[i] : u.side !== i) && canBreach(CARDS[u.card]) && cheb(u.x, u.y, tt.x, tt.y) <= RULES.warn) { lvl = 1; break; } }
      }
      d.up += ((lvl ? 1 : 0) - d.up) * Math.min(1, dt * 5);
      d.flag.visible = d.up > 0.02;
      if (d.flag.visible) {
        d.cloth.material = lvl === 2 ? this.m.flagRed : this.m.flagBlack;
        d.cloth.position.y = 0.5 + d.up * 2.15;
        const wave = lvl === 2 ? 9 : 4; const pos = d.cloth.geometry.attributes.position;
        d.cloth.rotation.y = Math.sin(t * wave * 0.5) * 0.25;
        d.cloth.scale.setScalar(lvl === 2 ? 1.2 + 0.1 * Math.sin(t * 12) : 1);
      }
    });
    this.crown.visible = false; this.beacon.visible = false; this.nextBeacon.visible = false;
  }
  toScreen(x, y, z) {
    const v = (this._v || (this._v = new THREE.Vector3())).set(x, y, z);
    this.world.localToWorld(v); v.project(this.camera);
    const w = this.r.domElement.clientWidth, h = this.r.domElement.clientHeight;
    return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h];
  }
  // 2D layer: health, power-up rings, shrine owners and timers, throne health
  drawLabels(m, ui) {
    this._nm = [];
    const g = this.g2, S = this.lblS || 1;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.lbl.width, this.lbl.height);
    if (!m || this.attract || this.hideLabels || !this.B) return;
    g.setTransform(S, 0, 0, S, 0, 0);
    const sc = Math.max(0.65, Math.min(1.25, this.r.domElement.clientHeight / 860 * 15 / Math.max(this.B.W, this.B.H) * 1.4)) * (this.hudScale || 1) * Math.pow(this.zoom || 1, 0.75);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const u of m.units) {
      const e = this.ents.get(u.id); if (!e) continue;
      const C = CARDS[u.card];
      const hov = ui && ui.hover === u.id;
      if (u.load > 0) {
        const [x, y] = this.toScreen(e.position.x, 0.05, e.position.z);
        g.lineWidth = 3.5 * sc; g.strokeStyle = TEAM[u.side].css;
        g.beginPath(); g.arc(x, y, 16 * sc, -Math.PI / 2, -Math.PI / 2 + (1 - u.load / RULES.load) * Math.PI * 2); g.stroke();
      }
      {
        // over each piece: just its health (number + bar in team colour), small, so the piece's own shape
        // does the talking. The piece under the pointer shows its full tag: kind, damage and role line.
        const [x, y] = this.toScreen(e.position.x, (PIECE_H[u.card] || 1) * PIECE_SCALE * (ROLE_SCALE[u.card] || 1) + (C.move === 'hop' ? 0.55 : 0.25), e.position.z);
        const f = Math.max(0, u.hp / u.max), fs = (hov ? 12.5 : 10) * sc;
        g.font = `800 ${fs}px system-ui`;
        const hpT = u.hp + '/' + u.max, dmT = hov && C.dmg ? '⚔' + C.dmg : '';
        const wHp = g.measureText(hpT).width, wDm = dmT ? g.measureText(dmT).width : 0;
        const ic = hov ? 15 * sc : 0, pad = 2.5 * sc, bw = (hov ? 20 : 16) * sc;
        const W = (ic ? ic + pad * 2 : pad * 1.5) + wHp + pad + bw + (dmT ? pad * 2 + wDm : 0) + pad * 1.5, H = (hov ? 16 : 13) * sc;
        let bx = x - W / 2; const by = y - H / 2;
        g.fillStyle = 'rgba(18,10,38,.82)'; rr(g, bx, by, W, H, 5 * sc); g.fill();
        g.lineWidth = 1.6 * sc; g.strokeStyle = TEAM[u.side].css; rr(g, bx, by, W, H, 5 * sc); g.stroke();
        if (ic) {
          g.fillStyle = KIND_CSS[u.card] || '#fff'; g.beginPath(); g.arc(bx + pad + ic / 2, y, ic / 2, 0, Math.PI * 2); g.fill();
          g.font = `${ic * 0.72}px system-ui`; g.fillStyle = '#fff'; g.fillText(KIND_ICON[u.card] || '', bx + pad + ic / 2, y + 0.5);
          bx += ic + pad * 2;
        } else bx += pad * 1.5;
        g.font = `800 ${fs}px system-ui`; g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText(hpT, bx, y + 0.5); bx += wHp + pad;
        g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(bx, y - 2.5 * sc, bw, 5 * sc);
        g.fillStyle = f > 0.34 ? TEAM[u.side].css : '#ff3355'; g.fillRect(bx, y - 2.5 * sc, bw * f, 5 * sc);
        if (C.life) { g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(bx, y + 3.5 * sc, bw * Math.max(0, u.life / C.life), 1.5 * sc); }
        bx += bw + pad * 2;
        if (dmT) { g.fillStyle = '#ffd34d'; g.fillText(dmT, bx, y + 0.5); }
        g.textAlign = 'center';
        // the piece's name, always, right above its health (white with a dark edge, so it reads on any ground)
        if (this.showNames !== false) {
          const nf = (hov ? 12.5 : 11.5) * sc; g.font = `900 ${nf}px system-ui`; let ny = by - nf * 0.62;
          // crowded pieces: a name that would sit on another one steps up a line (same name twice in one spot is written once)
          const nw = g.measureText(C.name).width / 2 + 2 * sc; const seen = this._nm; let skip = false;
          // a squad is named once: on its lowest-numbered soldier still standing close by
          if (C.squad && m && m.units.some((v) => v !== u && v.card === u.card && v.side === u.side && v.hp > 0 && v.id < u.id && Math.max(Math.abs(v.x - u.x), Math.abs(v.y - u.y)) <= 2)) skip = true;
          for (let k = 0; k < 2 && !skip; k++) { const hit = seen.find((q) => Math.abs(q.x - x) < q.w + nw && Math.abs(q.y - ny) < nf * 0.9); if (!hit) break; if (hit.n === C.name && Math.abs(hit.x - x) < nw) skip = true; else ny -= nf * 0.95; }
          if (!skip) {
            seen.push({ x, y: ny, w: nw, n: C.name });
            g.lineWidth = 3 * sc; g.strokeStyle = 'rgba(18,10,38,.92)'; g.lineJoin = 'round'; g.strokeText(C.name, x, ny);
            g.fillStyle = '#fff'; g.fillText(C.name, x, ny);
          }
        }
        const rt = hov && (this.roleTxt[u.card] || (this.roleTxt[u.card] = ROLE_TAG(u.card, C)));
        if (rt) {
          const rf = 9.5 * sc; g.font = `800 ${rf}px system-ui`; const rw = g.measureText(rt).width + 8 * sc, rh = 12 * sc, ry = by + H + 1.5 * sc;
          g.fillStyle = 'rgba(18,10,38,.78)'; rr(g, x - rw / 2, ry, rw, rh, 4 * sc); g.fill();
          g.fillStyle = '#ffe9a8'; g.fillText(rt, x, ry + rh / 2 + 0.5);
        }
      }
      if (u.frozen > 0) { const [x, y] = this.toScreen(e.position.x, 1.4, e.position.z); g.font = `${13 * sc}px system-ui`; g.fillStyle = '#dff6ff'; g.fillText('❄', x, y); }
    }
    // gold wells: who holds each one (+energy)
    for (const sh of m.b.shrines) {
      const o = m.paint ? m.paint[m.idx(sh.x, sh.y)] : -1;
      const [x, y] = this.toScreen(this.gx(sh.x), 0.5, this.gz(sh.y));
      g.font = `800 ${10 * sc}px system-ui`; g.lineWidth = 3 * sc; g.strokeStyle = 'rgba(40,20,70,.85)'; g.fillStyle = o >= 0 ? TEAM[o].css : '#ffc83d';
      const pct = Math.round(RULES.wellBoost * 100); const mineW = o >= 0 && (this.local || []).some((q) => (m.key ? m.key[q] : q) === o);
      const txt = o < 0 ? `⚡ +${pct}% energy` : mineW ? `⚡ yours +${pct}%` : `⚡ theirs +${pct}%`; g.strokeText(txt, x, y + 14 * sc); g.fillText(txt, x, y + 14 * sc);
    }
    // damage numbers
    for (const f of this.floats) {
      if (f.t < 0) continue; const k = f.t / 1.1;
      const [x, y] = this.toScreen(f.x, f.h + 0.2 + k * 0.9, f.z);
      g.globalAlpha = Math.min(1, (1 - k) * 2.2);
      if (f.bark) { g.font = `italic 800 ${12.5 * sc}px system-ui`; g.lineWidth = 3.5 * sc; g.strokeStyle = 'rgba(20,10,40,.92)'; g.fillStyle = '#fff6c9'; g.strokeText(f.txt, x, y); g.fillText(f.txt, x, y); continue; }
      g.font = `900 ${(f.big ? 20 : 15) * sc * (1 + Math.max(0, 0.25 - f.t) * 1.6)}px 'Lilita One', 'Arial Black', system-ui`;
      g.lineWidth = 4 * sc; g.strokeStyle = 'rgba(20,10,40,.92)'; g.fillStyle = f.css;
      g.strokeText(f.txt, x + 12 * sc, y); g.fillText(f.txt, x + 12 * sc, y);
    }
    g.globalAlpha = 1;
    // kings talk: a small speech bubble over the throne
    for (const k in this.says || {}) {
      const q = this.says[k], age = this.time - q.t0, th = m.b.thrones[k]; if (age > 2.8 || !th) { delete this.says[k]; continue; }
      const cw = this.lbl.width / S; let [x, y] = this.toScreen(this.gx(th.x), 2.7, this.gz(th.y));
      const pop = Math.min(1, age * 7); g.globalAlpha = Math.min(1, (2.8 - age) * 3);
      g.font = `800 ${12.5 * sc}px system-ui`; const w = g.measureText(q.txt).width + 16 * sc, h = 22 * sc * pop;
      x = Math.max(w / 2 + 4, Math.min(cw - w / 2 - 4, x)); y = Math.max(h + 50, y);
      g.fillStyle = '#fff'; rr(g, x - w / 2, y - h, w, h, 9 * sc); g.fill();
      g.beginPath(); g.moveTo(x - 5 * sc, y - 1); g.lineTo(x, y + 6 * sc); g.lineTo(x + 5 * sc, y - 1); g.closePath(); g.fill();
      g.lineWidth = 2 * sc; g.strokeStyle = TEAM[k] ? TEAM[k].css : '#333'; rr(g, x - w / 2, y - h, w, h, 9 * sc); g.stroke();
      if (pop >= 1) { g.fillStyle = '#1b1238'; g.textAlign = 'center'; g.fillText(q.txt, x, y - h / 2 + 0.5); }
    }
    g.globalAlpha = 1;
    // aiming the Firebomb: a bold outline round the 3x3 it will hit (wider than a fingertip, so it shows
    // round your thumb), the damage over it, and a "-6" over every enemy piece inside
    for (const mk of (ui && ui.marks) || []) { // a thick rim round a marked square, so it reads on any ground colour
      const C = CARDS[mk.card]; const r = (C && C.kind === 'spell' ? (C.r || 1) : 0) + 0.5;
      const pts = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([dx, dy]) => this.toScreen(this.gx(mk.x + dx), 0.06, this.gz(mk.y + dy)));
      g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath();
      g.lineJoin = 'round'; g.lineWidth = mk.pulse ? 5 : 3.5; g.strokeStyle = 'rgba(20,10,46,.9)'; g.stroke(); g.lineWidth = mk.pulse ? 3 : 2; g.strokeStyle = '#' + mk.hex.toString(16).padStart(6, '0'); g.stroke();
    }
    for (const cu of (ui && ui.cursors) || []) {
      const C = CARDS[cu.card]; if (!C || C.kind !== 'spell' || cu.x == null) continue;
      const r = C.r || 1, bad = cu.ok === false, col = bad ? '#ff3355' : '#ff8a1c';
      const pts = [[-r - 0.5, -r - 0.5], [r + 0.5, -r - 0.5], [r + 0.5, r + 0.5], [-r - 0.5, r + 0.5]].map(([dx, dy]) => this.toScreen(this.gx(cu.x + dx), 0.06, this.gz(cu.y + dy)));
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 8);
      g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath();
      g.fillStyle = bad ? 'rgba(255,51,85,.16)' : `rgba(255,138,28,${0.14 + 0.08 * pulse})`; g.fill();
      g.lineJoin = 'round'; g.lineWidth = 7 * sc; g.strokeStyle = 'rgba(30,10,20,.55)'; g.stroke();
      g.lineWidth = 3.5 * sc; g.strokeStyle = col; g.setLineDash([9 * sc, 5 * sc]); g.lineDashOffset = -this.time * 30; g.stroke(); g.setLineDash([]);
      const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4;
      const lab = bad ? 'Too far' : `💥 ${C.dmg} each`;
      g.font = `900 ${13 * sc}px system-ui`; const lw = g.measureText(lab).width + 14 * sc, lh = 20 * sc, ly = Math.min(...pts.map((q) => q[1])) - lh - 6 * sc;
      g.fillStyle = 'rgba(18,10,38,.9)'; rr(g, cx - lw / 2, ly, lw, lh, 8 * sc); g.fill(); g.lineWidth = 2 * sc; g.strokeStyle = col; rr(g, cx - lw / 2, ly, lw, lh, 8 * sc); g.stroke();
      g.fillStyle = '#fff'; g.fillText(lab, cx, ly + lh / 2 + 0.5);
      if (bad) continue;
      for (const u of m.units) {
        if (u.hp <= 0 || cheb(u.x, u.y, cu.x, cu.y) > r || !(m.foe ? m.foe(u.side, cu.side) : u.side !== cu.side)) continue;
        const e = this.ents.get(u.id); if (!e) continue;
        const kills = u.hp <= C.dmg;
        const [px, py] = this.toScreen(e.position.x, (PIECE_H[u.card] || 1) * PIECE_SCALE * (ROLE_SCALE[u.card] || 1) * 0.55, e.position.z);
        g.font = `900 ${(kills ? 17 : 14) * sc}px 'Lilita One', 'Arial Black', system-ui`; g.lineWidth = 4 * sc; g.strokeStyle = 'rgba(20,10,40,.92)'; g.fillStyle = kills ? '#ffdd55' : '#ff9a4a';
        const t2 = kills ? '💀' : '-' + C.dmg; g.strokeText(t2, px, py); g.fillText(t2, px, py);
      }
    }
    // kings: names (3+ seats) and the breach countdown
    m.p.forEach((p, i) => {
      const th = this.B.thrones[i]; if (!th || p.out) return;
      const [x, y] = this.toScreen(th.position.x, 3.3, th.position.z);
      if (m.n > 2) { g.font = `700 ${11 * sc}px system-ui`; g.lineWidth = 3 * sc; g.strokeStyle = 'rgba(30,15,55,.85)'; g.fillStyle = TEAM[i].css; g.strokeText(p.name, x, y - 14 * sc); g.fillText(p.name, x, y - 14 * sc); }
      if (p.breach > 0) {
        const left = Math.max(0, RULES.breach - p.breach), r = 17 * sc;
        g.fillStyle = 'rgba(40,0,10,.8)'; g.beginPath(); g.arc(x, y + 8 * sc, r + 3 * sc, 0, Math.PI * 2); g.fill();
        g.lineWidth = 4 * sc; g.strokeStyle = p.cont ? '#b9b0d6' : '#ff2a3d'; g.beginPath(); g.arc(x, y + 8 * sc, r, -Math.PI / 2, -Math.PI / 2 + (p.breach / RULES.breach) * Math.PI * 2); g.stroke();
        g.font = `400 ${17 * sc}px 'Lilita One', 'Arial Black', sans-serif`; g.fillStyle = p.cont ? '#cfc8e6' : '#fff'; g.fillText(left.toFixed(1), x, y + 9 * sc);
        if (p.cont) { g.font = `800 ${9 * sc}px system-ui`; g.fillStyle = '#cfc8e6'; g.fillText(RULES.contest > 0 ? 'SLOWED' : 'HELD', x, y + 34 * sc); }
      }
    });
  }

  // card art: each piece rendered once, small, to a data URL
  cardArt(kind, side) {
    const key = kind + side; this.art = this.art || {};
    if (this.art[key]) return this.art[key];
    const scene = new THREE.Scene(); scene.environment = this.envRT.texture; scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x664488, 1.2));
    const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(-2, 4, 3); scene.add(dl);
    const p = this.makePiece(kind, side); p.userData.inner.rotation.y = -0.55; p.children[1].visible = false; if (p.userData.wpn) p.userData.wpn.rotation.z = 0; scene.add(p);
    const reach = kind === 'lancer' || kind === 'champion' ? 0.45 : 0;
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    const h = PIECE_H[kind] || 0.9;
    cam.position.set(reach, h * 0.75, 2.6 * Math.max(0.85, h) + reach * 1.4); cam.lookAt(reach, h * 0.45, 0);
    const S = 128, rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 }); rt.texture.colorSpace = THREE.SRGBColorSpace;
    const r = this.r, prevT = r.getRenderTarget(), prevC = r.getClearAlpha();
    r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, cam);
    const px = new Uint8Array(S * S * 4); r.readRenderTargetPixels(rt, 0, 0, S, S, px);
    r.setRenderTarget(prevT); r.setClearAlpha(prevC);
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) img.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
    ctx.putImageData(img, 0, 0);
    rt.dispose();
    return (this.art[key] = cv.toDataURL());
  }
}
