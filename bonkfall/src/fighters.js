// Fighter roster: stats, normal moves (shared by fighting style) and unique specials.
// Units: 1 = about half a fighter's width; fighters are ~1.8 tall. Frames are 1/60 s.
// Hitbox: f:[first,last] active frames, x/y offset from the feet (x is "forward"), r radius,
// d damage %, a launch angle (deg, 0 = forward, 90 = up, 270 = straight down), b base knockback, g knockback growth.

const H = (f0, f1, x, y, r, d, a, b, g, extra) => ({ f: [f0, f1], x, y, r, d, a, b, g, ...extra });

// ---------- shared moveset by fighting style ----------
function swordMoves(reach = 1, pow = 1, clipSet = '1H') {
  const R = reach, P = pow;
  const c = (n) => `${clipSet}_Melee_Attack_${n}`;
  return {
    jab: { len: 18, clip: c('Stab'), c1: 0.6, hits: [H(4, 6, 0.85 * R, 1.0, 0.5, 3 * P, 28, 9, 6)], cancel: 11 },
    jab2: { len: 20, clip: c('Slice_Horizontal'), hits: [H(4, 6, 0.95 * R, 1.0, 0.55, 3 * P, 30, 9, 6)], cancel: 12 },
    jab3: { len: 30, clip: c('Slice_Diagonal'), hits: [H(6, 9, 1.0 * R, 1.0, 0.65, 5 * P, 38, 22, 34)] },
    ftilt: { len: 26, clip: c('Slice_Horizontal'), hits: [H(7, 10, 1.1 * R, 0.95, 0.62, 9 * P, 35, 16, 52)] },
    utilt: { len: 26, clip: c('Slice_Diagonal'), pitch: [[0, 0], [6, 35], [14, 55], [26, 0]], hits: [H(6, 11, 0.5 * R, 1.8, 0.7, 7 * P, 92, 18, 34), H(6, 11, -0.2, 2.1, 0.6, 7 * P, 95, 18, 34)] },
    dtilt: { len: 20, clip: 'Unarmed_Melee_Attack_Kick', crouch: true, hits: [H(5, 7, 1.0 * R, 0.25, 0.5, 6 * P, 74, 14, 30)] },
    dash: { len: 34, clip: c('Stab'), slide: 1.1, hits: [H(7, 13, 0.95 * R, 0.85, 0.65, 9 * P, 50, 22, 44)] },
    fsmash: { len: 50, clip: c('Chop'), charge: 9, hits: [H(16, 19, 1.25 * R, 1.0, 0.75, 16 * P, 36, 26, 78, { fx: 'heavy' })] },
    usmash: { len: 46, clip: c('Slice_Diagonal'), charge: 7, pitch: [[0, 0], [10, 50], [18, 75], [46, 0]], hits: [H(13, 18, 0.2, 2.2, 0.85, 15 * P, 88, 28, 72, { fx: 'heavy' })] },
    dsmash: { len: 46, clip: '2H_Melee_Attack_Spin', c1: 0.75, charge: 7, hits: [H(12, 15, 1.05 * R, 0.35, 0.6, 13 * P, 28, 24, 66), H(16, 19, -1.05 * R, 0.35, 0.6, 13 * P, 152, 24, 66)] },
    nair: { len: 34, clip: '2H_Melee_Attack_Spinning', roll: true, hits: [H(5, 18, 0, 0.9, 1.0, 9 * P, 45, 14, 34)], land: 7 },
    fair: { len: 36, clip: c('Chop'), hits: [H(9, 13, 1.0 * R, 1.1, 0.7, 11 * P, 42, 18, 52)], land: 12 },
    bair: { len: 32, clip: c('Slice_Horizontal'), turn: true, hits: [H(7, 10, -1.05 * R, 1.0, 0.65, 12 * P, 145, 20, 58)], land: 10 },
    uair: { len: 30, clip: c('Slice_Diagonal'), pitch: [[0, 0], [5, 70], [12, 110], [30, 0]], hits: [H(6, 11, 0.2, 2.1, 0.75, 8 * P, 88, 14, 40)], land: 8 },
    dair: { len: 42, clip: '1H_Melee_Attack_Jump_Chop', pitch: [[0, 0], [10, -40], [16, -70], [42, 0]], hits: [H(13, 17, 0.25, -0.1, 0.65, 13 * P, 270, 14, 44, { spike: true, fx: 'heavy' })], land: 18 },
  };
}

function unarmedMoves(pow = 1) {
  const P = pow;
  return {
    jab: { len: 14, clip: 'Unarmed_Melee_Attack_Punch_A', c1: 0.55, hits: [H(3, 5, 0.8, 1.05, 0.45, 2.5 * P, 25, 8, 5)], cancel: 9 },
    jab2: { len: 16, clip: 'Unarmed_Melee_Attack_Punch_B', c1: 0.55, hits: [H(3, 5, 0.85, 1.05, 0.45, 2.5 * P, 25, 8, 5)], cancel: 10 },
    jab3: { len: 28, clip: 'Unarmed_Melee_Attack_Kick', hits: [H(6, 9, 0.95, 0.9, 0.6, 5 * P, 40, 22, 36)] },
    ftilt: { len: 22, clip: 'Unarmed_Melee_Attack_Kick', hits: [H(6, 9, 1.05, 0.85, 0.55, 8 * P, 32, 15, 50)] },
    utilt: { len: 22, clip: 'Unarmed_Melee_Attack_Punch_A', pitch: [[0, 0], [5, 60], [12, 80], [22, 0]], hits: [H(5, 10, 0.3, 1.9, 0.65, 6 * P, 93, 18, 30)] },
    dtilt: { len: 16, clip: 'Unarmed_Melee_Attack_Kick', crouch: true, hits: [H(4, 6, 0.95, 0.25, 0.45, 5 * P, 78, 12, 28)] },
    dash: { len: 30, clip: 'Unarmed_Melee_Attack_Kick', slide: 1.3, hits: [H(5, 12, 0.85, 0.8, 0.6, 8 * P, 55, 20, 42)] },
    fsmash: { len: 44, clip: 'Unarmed_Melee_Attack_Punch_B', charge: 8, hits: [H(14, 17, 1.1, 1.05, 0.65, 15 * P, 36, 26, 76, { fx: 'heavy' })] },
    usmash: { len: 42, clip: 'Unarmed_Melee_Attack_Punch_A', charge: 6, pitch: [[0, 0], [8, 70], [16, 95], [42, 0]], hits: [H(11, 16, 0.2, 2.1, 0.75, 14 * P, 88, 28, 70, { fx: 'heavy' })] },
    dsmash: { len: 40, clip: 'Unarmed_Melee_Attack_Kick', charge: 6, spinY: true, hits: [H(10, 13, 1.0, 0.3, 0.55, 12 * P, 30, 22, 64), H(13, 16, -1.0, 0.3, 0.55, 12 * P, 150, 22, 64)] },
    nair: { len: 30, clip: 'Unarmed_Melee_Attack_Kick', roll: true, hits: [H(4, 16, 0, 0.9, 0.9, 8 * P, 45, 12, 32)], land: 6 },
    fair: { len: 30, clip: 'Unarmed_Melee_Attack_Punch_B', hits: [H(7, 11, 0.95, 1.05, 0.6, 10 * P, 40, 16, 50)], land: 10 },
    bair: { len: 28, clip: 'Unarmed_Melee_Attack_Kick', turn: true, hits: [H(6, 9, -1.0, 0.9, 0.6, 11 * P, 145, 20, 56)], land: 9 },
    uair: { len: 28, clip: 'Unarmed_Melee_Attack_Kick', pitch: [[0, 0], [5, 120], [12, 200], [28, 360]], hits: [H(5, 10, 0.1, 2.0, 0.7, 7 * P, 86, 14, 38)], land: 7 },
    dair: { len: 38, clip: 'Unarmed_Melee_Attack_Kick', pitch: [[0, 0], [8, -60], [14, -85], [38, 0]], hits: [H(11, 15, 0.2, -0.15, 0.6, 12 * P, 270, 12, 42, { spike: true, fx: 'heavy' })], land: 16 },
  };
}

function staffMoves(pow = 1) {
  const P = pow;
  return {
    jab: { len: 18, clip: '2H_Melee_Attack_Stab', c1: 0.55, hits: [H(4, 6, 1.0, 1.0, 0.5, 3 * P, 28, 9, 6)], cancel: 11 },
    jab2: { len: 20, clip: '2H_Melee_Attack_Slice', hits: [H(4, 7, 1.0, 1.0, 0.55, 3 * P, 30, 9, 6)], cancel: 13 },
    jab3: { len: 32, clip: '2H_Melee_Attack_Spinning', hits: [H(5, 12, 0.7, 1.0, 0.95, 5 * P, 40, 22, 32, { rehit: 5 })] },
    ftilt: { len: 28, clip: '2H_Melee_Attack_Slice', hits: [H(7, 11, 1.25, 1.0, 0.65, 8 * P, 35, 16, 48)] },
    utilt: { len: 28, clip: '2H_Melee_Attack_Spinning', pitch: [[0, 0], [6, 80], [20, 90], [28, 0]], hits: [H(6, 16, 0, 2.0, 0.9, 7 * P, 90, 16, 30, { rehit: 6 })] },
    dtilt: { len: 22, clip: '2H_Melee_Attack_Stab', crouch: true, hits: [H(6, 8, 1.3, 0.25, 0.5, 6 * P, 70, 13, 28)] },
    dash: { len: 34, clip: '2H_Melee_Attack_Stab', slide: 1.1, hits: [H(7, 13, 1.1, 0.9, 0.6, 8 * P, 50, 20, 42)] },
    fsmash: { len: 52, clip: '2H_Melee_Attack_Chop', charge: 10, hits: [H(18, 21, 1.4, 1.0, 0.8, 15 * P, 38, 26, 74, { fx: 'magic' })] },
    usmash: { len: 48, clip: '2H_Melee_Attack_Spinning', charge: 8, pitch: [[0, 0], [10, 90], [40, 90], [48, 0]], hits: [H(12, 24, 0, 2.2, 1.0, 3 * P, 90, 8, 0, { rehit: 4 }), H(25, 27, 0, 2.4, 1.1, 8 * P, 90, 30, 66, { fx: 'magic' })] },
    dsmash: { len: 46, clip: '2H_Melee_Attack_Spin', c1: 0.75, charge: 8, hits: [H(12, 15, 1.25, 0.35, 0.6, 13 * P, 25, 24, 64), H(16, 19, -1.25, 0.35, 0.6, 13 * P, 155, 24, 64)] },
    nair: { len: 36, clip: '2H_Melee_Attack_Spinning', hits: [H(5, 20, 0, 1.0, 1.1, 3 * P, 45, 10, 4, { rehit: 6 }), H(21, 23, 0, 1.0, 1.15, 5 * P, 45, 18, 36)], land: 8 },
    fair: { len: 38, clip: '2H_Melee_Attack_Slice', hits: [H(9, 13, 1.25, 1.05, 0.65, 10 * P, 40, 16, 50)], land: 12 },
    bair: { len: 34, clip: '2H_Melee_Attack_Stab', turn: true, hits: [H(8, 11, -1.3, 1.0, 0.6, 11 * P, 145, 20, 56)], land: 11 },
    uair: { len: 32, clip: '2H_Melee_Attack_Spinning', pitch: [[0, 0], [6, 90], [26, 90], [32, 0]], hits: [H(6, 14, 0, 2.2, 0.85, 8 * P, 88, 14, 38)], land: 8 },
    dair: { len: 42, clip: '2H_Melee_Attack_Chop', pitch: [[0, 0], [10, -60], [18, -80], [42, 0]], hits: [H(14, 18, 0.3, -0.2, 0.65, 12 * P, 270, 14, 42, { spike: true, fx: 'magic' })], land: 18 },
  };
}

// ---------- the roster ----------
export const FIGHTERS = [
  {
    key: 'rowan', name: 'Rowan', title: 'The Oathblade', model: 'knight', show: ['1H_Sword', 'Round_Shield'],
    color: '#4dabf7', style: 'Balanced sword and shield. Easy to learn, no weak spots.',
    trait: 'Shield up: blocks shots from the front while standing still.',
    stats: { weight: 102, walk: 3.6, run: 7.6, air: 4.6, airAcc: 0.55, grav: 0.62, fall: 11, ffall: 16, jump: 15.2, djump: 13.6, jumps: 2 },
    moves: swordMoves(1.05, 1.0),
    specials: {
      n: { type: 'proj', label: 'Sword Beam', clip: '1H_Melee_Attack_Slice_Horizontal', len: 36, fire: 12, proj: { kind: 'beam', speed: 17, life: 34, r: 0.45, d: 6, a: 30, b: 16, g: 30, color: '#9be7ff' } },
      s: { type: 'lunge', label: 'Shield Rush', clip: 'Block_Attack', len: 34, speed: 13, from: 6, to: 18, armor: [6, 18], hit: H(6, 18, 0.8, 1.0, 0.65, 8, 40, 26, 40), airOnce: true },
      u: { type: 'rise', label: 'Rising Blade', clip: '1H_Melee_Attack_Slice_Diagonal', len: 40, vy: 21, vx: 3.5, from: 5, hit: H(5, 16, 0.5, 1.4, 0.8, 4, 85, 8, 0, { rehit: 4 }), last: H(17, 19, 0.4, 2.0, 0.9, 6, 70, 26, 52), pitchSpin: true },
      d: { type: 'counter', label: 'Riposte', clip: 'Block', hitClip: '1H_Melee_Attack_Slice_Horizontal', len: 40, window: [5, 26], mult: 1.3, minD: 8 },
    },
  },
  {
    key: 'grimtusk', name: 'Grimtusk', title: 'The Avalanche', model: 'barbarian', show: ['2H_Axe'],
    color: '#ff8787', style: 'Huge, slow and terrifying. Every swing can end a stock.',
    trait: 'Rage: hits harder the more damage he has taken.',
    stats: { weight: 128, walk: 3.0, run: 6.6, air: 4.0, airAcc: 0.45, grav: 0.7, fall: 12.5, ffall: 17.5, jump: 15.0, djump: 13.0, jumps: 2, armorSmash: true },
    moves: swordMoves(1.09, 1.15, '2H'),
    specials: {
      n: { type: 'charge', label: 'Earthsplitter', clip: '2H_Melee_Attack_Chop', len: 44, hold: 70, release: 14, armor: true, hit: H(14, 18, 1.2, 0.9, 0.85, 14, 40, 30, 70, { fx: 'heavy' }), maxMult: 2.0 },
      s: { type: 'lunge', label: 'Bull Charge', clip: '2H_Melee_Attack_Stab', len: 40, speed: 11.5, from: 8, to: 24, armor: [8, 24], hit: H(8, 24, 0.9, 1.0, 0.7, 11, 38, 30, 50), airOnce: true },
      u: { type: 'rise', label: 'Whirlwind', clip: '2H_Melee_Attack_Spinning', loopClip: true, len: 46, vy: 17, vx: 5, from: 6, hit: H(6, 30, 0, 1.0, 1.15, 3, 80, 10, 0, { rehit: 5 }), last: H(31, 33, 0, 1.0, 1.2, 6, 50, 30, 60) },
      d: { type: 'slam', label: 'Quake Slam', clip: '2H_Melee_Attack_Chop', len: 44, plunge: 26, hit: H(4, 40, 0.1, 0.3, 0.7, 10, 270, 20, 40, { spike: true }), wave: { d: 9, a: 75, b: 24, g: 44, speed: 12, life: 22 } },
    },
  },
  {
    key: 'lumen', name: 'Lumen', title: 'Star Weaver', model: 'mage', show: ['2H_Staff'],
    color: '#b197fc', style: 'Floaty zoner. Keeps you away with magic and teleports out of trouble.',
    trait: 'Float: hold Jump in the air to hover for a moment.',
    stats: { weight: 84, walk: 3.4, run: 6.8, air: 4.4, airAcc: 0.5, grav: 0.5, fall: 9, ffall: 13.5, jump: 14.6, djump: 13.4, jumps: 2, float: 80 },
    moves: staffMoves(0.91),
    specials: {
      n: { type: 'proj', label: 'Star Bolt', clip: 'Spellcast_Shoot', len: 34, fire: 10, chargeMax: 60, proj: { kind: 'orb', speed: 13, life: 70, r: 0.4, d: 5, a: 35, b: 12, g: 28, color: '#d0bfff' }, chargeProj: { r: 0.85, d: 15, b: 24, g: 60 } },
      s: { type: 'proj', label: 'Wisp', clip: 'Spellcast_Raise', len: 40, fire: 14, once: 'wisp', proj: { kind: 'wisp', speed: 6.5, life: 200, r: 0.45, d: 6, a: 50, b: 18, g: 34, homing: 0.06, color: '#ffd43b' } },
      u: { type: 'blink', label: 'Blink', clip: 'Spawn_Air', len: 40, dist: 6.5, vanish: [8, 20] },
      d: { type: 'reflect', label: 'Mirror Ward', clip: 'Block', len: 30, window: [4, 22], hit: H(4, 6, 0, 1.0, 1.1, 3, 60, 18, 10) },
    },
  },
  {
    key: 'vex', name: 'Vex', title: 'Twin Fang', model: 'rogue', show: ['Knife', 'Knife_Offhand'],
    color: '#63e6be', style: 'Lightning fast combos with two daggers. Light, so she flies far.',
    trait: 'Three jumps, and quicker dodges.',
    stats: { weight: 85, walk: 4.2, run: 9.4, air: 5.3, airAcc: 0.7, grav: 0.72, fall: 12.5, ffall: 18.5, jump: 15.6, djump: 13.6, jumps: 3, quickDodge: true },
    moves: (() => {
      const m = swordMoves(0.96, 0.96, 'Dualwield');
      m.jab = { len: 12, clip: 'Dualwield_Melee_Attack_Stab', c1: 0.5, hits: [H(3, 4, 0.85, 1.0, 0.45, 2.5, 25, 8, 5)], cancel: 8 };
      m.jab2 = { len: 14, clip: 'Dualwield_Melee_Attack_Slice', c1: 0.6, hits: [H(3, 5, 0.9, 1.0, 0.5, 2.5, 25, 8, 5)], cancel: 9 };
      m.ftilt = { len: 22, clip: 'Dualwield_Melee_Attack_Slice', hits: [H(5, 8, 1.0, 1.0, 0.6, 8, 34, 15, 50)] };
      return m;
    })(),
    specials: {
      n: { type: 'proj', label: 'Fan of Knives', clip: 'Throw', len: 28, fire: 9, burst: 3, burstGap: 3, proj: { kind: 'knife', speed: 22, life: 28, r: 0.28, d: 3, a: 20, b: 8, g: 10, color: '#e9ecef' } },
      s: { type: 'lunge', label: 'Shadowstep', clip: 'Dodge_Forward', len: 30, speed: 19, from: 4, to: 13, intangible: [4, 13], hit: H(12, 14, 0.4, 1.0, 0.8, 7, 40, 20, 40), airOnce: true, fx: 'shadow' },
      u: { type: 'rise', label: 'Gale Flip', clip: 'Jump_Full_Short', len: 34, vy: 20, vx: 6, from: 6, aim: true, hit: H(6, 12, 0.2, 1.0, 0.8, 7, 80, 18, 36), pitchSpin: true },
      d: { type: 'trap', label: 'Smoke Bomb', clip: 'Throw', len: 30, fire: 10, trap: { kind: 'smoke', life: 360, r: 0.9, d: 6, a: 85, b: 22, g: 26, color: '#868e96' } },
    },
  },
  {
    key: 'wren', name: 'Wren', title: 'Hooded Ranger', model: 'rogue_hooded', show: ['1H_Crossbow', 'Knife_Offhand'],
    color: '#a9e34b', style: 'Sharpshooter. Controls the stage with bolts, traps and explosives.',
    trait: 'Quickdraw: her bolts fly faster the longer she stands still.',
    stats: { weight: 92, walk: 3.9, run: 8.2, air: 4.8, airAcc: 0.6, grav: 0.64, fall: 11.5, ffall: 16.5, jump: 15.4, djump: 13.6, jumps: 2 },
    moves: unarmedMoves(1.02),
    specials: {
      n: { type: 'proj', label: 'Crossbow', clip: '1H_Ranged_Shoot', len: 30, fire: 7, quickdraw: true, proj: { kind: 'bolt', speed: 24, life: 40, r: 0.3, d: 8, a: 25, b: 15, g: 34, color: '#ffe066' } },
      s: { type: 'proj', label: 'Blast Bolt', clip: '1H_Ranged_Shoot', len: 40, fire: 12, once: 'blast', proj: { kind: 'bomb', speed: 10, vy: 7, grav: 0.35, life: 120, r: 0.35, d: 12, a: 50, b: 26, g: 52, explode: 1.6, color: '#ff922b' } },
      u: { type: 'rise', label: 'Updraft Volley', clip: '1H_Ranged_Shoot', len: 38, vy: 20, vx: 4, from: 6, fireDown: { kind: 'bolt', speed: 20, life: 24, r: 0.3, d: 5, a: 270, b: 10, g: 20, color: '#ffe066' } },
      d: { type: 'trap', label: 'Snare', clip: 'Use_Item', len: 34, fire: 14, ground: true, trap: { kind: 'snare', life: 600, r: 0.7, d: 4, stun: 70, color: '#adb5bd' } },
    },
  },
  {
    key: 'rattle', name: 'Rattlebones', title: 'Graveyard Guard', model: 'skeleton_warrior', weapons: { r: 'Skeleton_Blade', l: 'Skeleton_Shield_Large_A' },
    color: '#ced4da', style: 'Sturdy undead knight. Tanks hits with armor and his big shield.',
    trait: 'Bone armor: his smash attacks shrug off light hits.',
    stats: { weight: 112, walk: 3.3, run: 7.0, air: 4.3, airAcc: 0.5, grav: 0.66, fall: 11.5, ffall: 16.5, jump: 14.8, djump: 13.2, jumps: 2, armorSmash: true },
    moves: swordMoves(1.05, 1.08),
    specials: {
      n: { type: 'proj', label: 'Bone Toss', clip: 'Throw', len: 36, fire: 14, once: 'bone', proj: { kind: 'bone', speed: 14, life: 90, r: 0.42, d: 7, a: 40, b: 16, g: 34, boomerang: true, color: '#f1f3f5' } },
      s: { type: 'lunge', label: 'Tomb Rush', clip: 'Block_Attack', len: 38, speed: 12, from: 7, to: 20, armor: [7, 20], hit: H(7, 20, 0.85, 1.0, 0.7, 10, 36, 28, 46), airOnce: true },
      u: { type: 'rise', label: 'Marrow Spin', clip: '2H_Melee_Attack_Spinning', loopClip: true, len: 42, vy: 18, vx: 4, from: 5, hit: H(5, 26, 0, 1.0, 1.05, 3, 82, 9, 0, { rehit: 5 }), last: H(27, 29, 0, 1.0, 1.1, 6, 55, 28, 56) },
      d: { type: 'counter', label: 'Grave Guard', clip: 'Blocking', hitClip: 'Block_Attack', len: 44, window: [4, 30], mult: 1.15, minD: 9 },
    },
  },
  {
    key: 'mortis', name: 'Mortis', title: 'Bone Sorcerer', model: 'skeleton_mage', weapons: { r: 'Skeleton_Staff' },
    color: '#da77f2', style: 'Tricky caster. Summons grave hands and curse mines from afar.',
    trait: 'Float: hold Jump in the air to hover for a moment.',
    stats: { weight: 92, walk: 3.3, run: 6.9, air: 4.4, airAcc: 0.5, grav: 0.55, fall: 9.5, ffall: 14.5, jump: 14.8, djump: 13.4, jumps: 2, float: 60 },
    moves: staffMoves(0.94),
    specials: {
      n: { type: 'proj', label: 'Soul Orb', clip: 'Spellcast_Shoot', len: 40, fire: 12, once: 'soul', proj: { kind: 'soul', speed: 6, life: 120, r: 0.6, d: 2, a: 40, b: 6, g: 2, rehit: 10, pierce: true, finish: { d: 6, b: 20, g: 40 }, color: '#e599f7' } },
      s: { type: 'erupt', label: 'Grave Hands', clip: 'Spellcast_Summon', c1: 0.35, len: 44, fire: 16, dist: 4.5, delay: 18, hit: H(0, 10, 0, 0.8, 0.9, 12, 85, 26, 50) },
      u: { type: 'rise', label: 'Spirit Lift', clip: 'Spawn_Air', len: 44, vy: 18.5, vx: 5, from: 4, float: true, hit: H(4, 12, 0, 1.0, 0.95, 6, 80, 16, 30) },
      d: { type: 'trap', label: 'Curse Mine', clip: 'Spellcast_Raise', c1: 0.4, len: 36, fire: 14, ground: true, trap: { kind: 'curse', life: 900, r: 0.75, d: 14, a: 80, b: 30, g: 46, arm: 40, color: '#be4bdb' } },
    },
  },
  {
    key: 'grin', name: 'Grin', title: 'Axe Jester', model: 'skeleton_rogue', weapons: { r: 'Skeleton_Axe' },
    color: '#ffa94d', style: 'Wild axe-throwing trickster. Great at chasing people off the stage.',
    trait: 'Wall of axes: his thrown axe comes back and hits again.',
    stats: { weight: 97, walk: 3.9, run: 8.6, air: 5.0, airAcc: 0.62, grav: 0.66, fall: 12, ffall: 17, jump: 15.4, djump: 13.8, jumps: 2 },
    moves: swordMoves(1.04, 1.05),
    specials: {
      n: { type: 'proj', label: 'Axe Boomerang', clip: 'Throw', len: 34, fire: 12, once: 'axe', hideWeapon: true, proj: { kind: 'axe', speed: 15, life: 80, r: 0.5, d: 8, a: 42, b: 18, g: 40, boomerang: true, color: '#ffa94d' } },
      s: { type: 'lunge', label: 'Spin Cycle', clip: '2H_Melee_Attack_Spinning', loopClip: true, len: 42, speed: 9, from: 6, to: 30, hit: H(6, 30, 0.2, 1.0, 1.0, 3, 60, 10, 0, { rehit: 5 }), last: H(31, 33, 0.3, 1.0, 1.05, 5, 40, 26, 46), airOnce: true },
      u: { type: 'rise', label: 'Axe-copter', clip: '2H_Melee_Attack_Spinning', loopClip: true, len: 48, vy: 15, vx: 5.5, from: 4, sustain: 24, hit: H(4, 30, 0, 1.6, 1.0, 2, 85, 8, 0, { rehit: 5 }), last: H(31, 33, 0, 1.6, 1.05, 5, 70, 24, 50) },
      d: { type: 'slam', label: 'Dive Chop', clip: '1H_Melee_Attack_Jump_Chop', len: 40, plunge: 24, hop: 10, hit: H(4, 36, 0.5, 0.4, 0.7, 11, 280, 16, 42, { spike: true }) },
    },
  },
  {
    key: 'knuckles', name: 'Knuckles', title: 'Bare-Bone Brawler', model: 'skeleton_minion',
    color: '#ffd43b', style: 'Fists only. Builds combos, then cashes out with a massive punch.',
    trait: 'Combo heat: each hit in a quick string adds +6% damage.',
    stats: { weight: 102, walk: 3.9, run: 8.6, air: 4.9, airAcc: 0.62, grav: 0.68, fall: 12, ffall: 17.5, jump: 15.4, djump: 13.8, jumps: 2, comboHeat: true },
    moves: unarmedMoves(1.2),
    specials: {
      n: { type: 'charge', label: 'Megaton Punch', clip: 'Unarmed_Melee_Attack_Punch_B', len: 40, hold: 90, release: 12, armor: false, hit: H(12, 15, 1.0, 1.05, 0.75, 10, 38, 26, 64, { fx: 'heavy' }), maxMult: 2.4 },
      s: { type: 'lunge', label: 'Flying Knee', clip: 'Unarmed_Melee_Attack_Kick', len: 32, speed: 15, from: 6, to: 16, hit: H(6, 16, 0.7, 0.9, 0.6, 9, 42, 22, 46), airOnce: true },
      u: { type: 'rise', label: 'Sky Uppercut', clip: 'Unarmed_Melee_Attack_Punch_A', len: 40, vy: 21, vx: 3, from: 5, hit: H(5, 9, 0.5, 1.6, 0.75, 10, 85, 26, 52, { fx: 'heavy' }), last: H(10, 18, 0.3, 1.9, 0.6, 3, 85, 14, 10) },
      d: { type: 'slam', label: 'Meteor Drop', clip: 'Unarmed_Melee_Attack_Kick', len: 40, plunge: 28, hop: 9, hit: H(4, 36, 0.1, 0.2, 0.7, 9, 275, 14, 38, { spike: true }), wave: { d: 7, a: 70, b: 20, g: 34, speed: 10, life: 16 } },
    },
  },
];

export const FIGHTER_BY_KEY = Object.fromEntries(FIGHTERS.map((f) => [f.key, f]));

// Shared throws (used by every fighter, scaled a little by weight class)
export const THROWS = {
  f: { d: 7, a: 40, b: 30, g: 42 },
  b: { d: 9, a: 140, b: 32, g: 52 },
  u: { d: 6, a: 88, b: 26, g: 46 },
  d: { d: 5, a: 75, b: 22, g: 14 },
};

// For AI and UI: first active frame and reach box of every move
export function moveInfo(m) {
  if (!m.hits || !m.hits.length) return null;
  let start = 999, minX = 99, maxX = -99, minY = 99, maxY = -99;
  for (const h of m.hits) {
    start = Math.min(start, h.f[0]);
    minX = Math.min(minX, h.x - h.r); maxX = Math.max(maxX, h.x + h.r);
    minY = Math.min(minY, h.y - h.r); maxY = Math.max(maxY, h.y + h.r);
  }
  return { start: start + (m.charge ? 0 : 0), minX, maxX, minY, maxY, len: m.len };
}
