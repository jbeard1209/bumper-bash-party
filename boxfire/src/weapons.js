// Weapons. zoom = how much aiming down sights magnifies (the rail has a real scope).
// Dec 21: sights magnify more (rifle 2x) and damage drops off later and less, because on a phone enemies
// at range were a few pixels tall and took 8 to 10 hits.
// All are instant-hit ("hitscan"): the shot lands where you aim the moment you click.

export const WEAPONS = {
  rifle: {
    name: 'Pulse Rifle', short: 'Rifle', desc: 'Full-auto all-rounder.',
    auto: true, rate: 9.5, dmg: 18, head: 1.6, pellets: 1, spread: 0.008, moveSpread: 0.03,
    mag: 30, reload: 1.5, range: 120, recoil: 0.012, speed: 1, color: '#33d1ff', falloff: [36, 80, 0.7], zoom: 2, adsTime: 0.2,
  },
  smg: {
    name: 'Buzz SMG', short: 'SMG', desc: 'Sprays fast, moves fastest.',
    auto: true, rate: 14, dmg: 15, head: 1.4, pellets: 1, spread: 0.02, moveSpread: 0.03,
    mag: 40, reload: 1.3, range: 80, recoil: 0.008, speed: 1.08, color: '#7dff6a', falloff: [26, 60, 0.65], zoom: 1.5, adsTime: 0.15,
  },
  scatter: {
    name: 'Scatter Cannon', short: 'Scatter', desc: 'Close-range pellet blast.',
    auto: false, rate: 1.7, dmg: 13, head: 1.3, pellets: 9, spread: 0.055, moveSpread: 0.01,
    mag: 6, reload: 1.7, range: 45, recoil: 0.05, speed: 1.05, color: '#ffb23d', falloff: [13, 31, 0.5], zoom: 1.2, adsTime: 0.2, adsSpread: 0.8,
  },
  rail: {
    name: 'Longshot Rail', short: 'Rail', desc: 'Aim for the 6x scope. Headshot = one hit.',
    auto: false, rate: 1.0, dmg: 80, head: 1.5, pellets: 1, spread: 0.0, moveSpread: 0.06, hipSpread: 0.035,
    mag: 5, reload: 1.6, range: 200, recoil: 0.06, speed: 0.95, color: '#ff4fd8', scope: true, falloff: [200, 200, 1], zoom: 6, adsTime: 0.27,
  },
  cannon: {
    name: 'Hand Cannon', short: 'Cannon', desc: 'Slow, heavy pistol.',
    auto: false, rate: 3.0, dmg: 40, head: 1.7, pellets: 1, spread: 0.004, moveSpread: 0.025,
    mag: 8, reload: 1.4, range: 100, recoil: 0.04, speed: 1.05, color: '#ffe14d', falloff: [32, 75, 0.7], zoom: 1.6, adsTime: 0.18,
  },
};

// the default backup gun (press F, 1 / 2 or scroll to swap; on a phone, the ⇄ button)
WEAPONS.pistol = {
  name: 'Snap Pistol', short: 'Pistol', desc: 'Quick backup sidearm.',
  auto: false, rate: 5.5, dmg: 24, head: 1.6, pellets: 1, spread: 0.006, moveSpread: 0.02,
  mag: 12, reload: 1.1, range: 90, recoil: 0.025, speed: 1.06, color: '#e9ecf2', falloff: [24, 60, 0.65], zoom: 1.4, adsTime: 0.14,
};

// Two more backups (Dec 26), so the second gun is a choice like the first. Backups are lighter than main guns
// on purpose: a rail with a full shotgun behind it would cover every range.
WEAPONS.burst = {
  name: 'Hornet Machine Pistol', short: 'Hornet', desc: 'Tiny full-auto. Empties fast.',
  auto: true, rate: 13, dmg: 11, head: 1.4, pellets: 1, spread: 0.022, moveSpread: 0.025,
  mag: 20, reload: 1.2, range: 60, recoil: 0.009, speed: 1.06, color: '#8fe8d0', falloff: [16, 40, 0.55], zoom: 1.3, adsTime: 0.14, side: true,
};
WEAPONS.stub = {
  name: 'Stubby Sawn-off', short: 'Stubby', desc: 'Two shells. Point-blank only.',
  auto: false, rate: 1.6, dmg: 11, head: 1.25, pellets: 8, spread: 0.075, moveSpread: 0.01,
  mag: 2, reload: 1.5, range: 30, recoil: 0.06, speed: 1.06, color: '#e0a070', falloff: [7, 18, 0.4], zoom: 1.15, adsTime: 0.16, adsSpread: 0.85, side: true,
};
WEAPONS.pistol.side = true;

export const LOADOUTS = ['rifle', 'smg', 'scatter', 'rail', 'cannon'];
// the backup guns you can pick from (the Hand Cannon can be either, but not both at once)
export const SIDEARMS = ['pistol', 'cannon', 'burst', 'stub'];
export const sideFor = (main, side) => (SIDEARMS.includes(side) && side !== main ? side : main === 'pistol' ? 'cannon' : 'pistol');
export const SWAP_TIME = 0.32;
// Grenades (reworked Dec 21: the owner found them pointless; they could never knock out a healthy enemy
// and went off on a timer wherever they happened to be). Now a grenade goes off `fuse` seconds after it
// first lands or hits a wall (`maxFuse` at the latest), so it bursts where you put it, and a burst
// within about 1.8 m is a knockout from full health. Further out it still only hurts.
// Dec 26: you hold 2 and each one comes back `recharge` seconds after it is thrown (one at a time), so two
// back to back is fine but forty in a row is not. Thrown harder (`speed`, was 17) so a grenade reaches a
// camper about 30 m away. Your own grenade never hurts you (selfMul 0): nothing of yours does.
export const NADE = { count: 2, recharge: 12, fuse: 0.7, maxFuse: 3, radius: 6, dmg: 130, selfMul: 0, push: 15, grav: 20, speed: 22, lift: 3.5 };
export const DASH = { cd: 6, speed: 8, up: 0.8 }; // a short tactical sidestep, not a launch
export const STREAKS = { 3: 'radar', 5: 'shield', 7: 'hyper' };
// Weapon Ladder: two kills on each rung, last kill wins
export const LADDER = ['smg', 'rifle', 'scatter', 'cannon', 'rail'];

export function falloff(w, dist) {
  const [a, b, min] = w.falloff;
  if (dist <= a) return 1;
  if (dist >= b) return min;
  return 1 - (1 - min) * ((dist - a) / (b - a));
}
