// Stage layouts (collision) and hazards. Visuals live in stageviz.js.
// Platforms: x0..x1 at top height y. solid ones have thickness h and grabbable ledges; soft ones can be jumped through.
export const STAGES = [
  {
    key: 'castle', name: 'Castle Ramparts', blurb: 'Classic layout: a big wall and three floating platforms.',
    theme: 'castle', sky: ['#2f7fe0', '#9fd0ff', '#ffe7b8'], sun: [0.4, 0.9, 0.3],
    blast: { l: -23, r: 23, t: 19, b: -12 },
    plats: [
      { x0: -9, x1: 9, y: 0, h: 4, solid: true, ledge: true },
      { x0: -6.2, x1: -2.4, y: 3.2 },
      { x0: 2.4, x1: 6.2, y: 3.2 },
      { x0: -1.9, x1: 1.9, y: 6.2 },
    ],
    spawns: [[-6, 0], [6, 0], [-2.5, 0], [2.5, 0], [-4.3, 3.2], [4.3, 3.2], [0, 6.2], [-8, 0], [8, 0], [0, 0]],
    zones: [[0, 0, 5], [-4.3, 3.2, 3.6], [4.3, 3.2, 3.6], [0, 6.2, 3.6], [-6, 0, 4], [6, 0, 4]],
  },
  {
    key: 'isles', name: 'Windmill Isles', blurb: 'Floating islands, drifting platforms and strong gusts of wind.',
    theme: 'isles', sky: ['#3a8ff0', '#b5e0ff', '#fff1cf'], sun: [-0.5, 0.8, 0.35],
    blast: { l: -24, r: 24, t: 19, b: -12 },
    plats: [
      { x0: -6.5, x1: 6.5, y: 0, h: 3.2, solid: true, ledge: true },
      { x0: -11.5, x1: -8.6, y: 2.2, h: 1.6, solid: true, ledge: true },
      { x0: 8.6, x1: 11.5, y: 2.2, h: 1.6, solid: true, ledge: true },
      { x0: -2.4, x1: 2.4, y: 4.4, move: { ax: 4.2, ay: 0, period: 520 } },
      { x0: -1.6, x1: 1.6, y: 8.2, move: { ax: 0, ay: 1.3, period: 300 } },
    ],
    wind: { every: 1100, warn: 150, dur: 280, force: 3.6 },
    spawns: [[-4, 0], [4, 0], [-10, 2.2], [10, 2.2], [0, 0], [-2, 0], [2, 0], [0, 4.4], [-5.5, 0], [5.5, 0]],
    zones: [[0, 0, 5], [-10, 2.2, 2.9], [10, 2.2, 2.9], [0, 4.4, 4.8]],
  },
  {
    key: 'graves', name: 'Hollow Graves', blurb: 'Moonlit graveyard. Watch for grabbing hands bursting from the dirt.',
    theme: 'graves', sky: ['#120a2e', '#3b2070', '#ff8a3d'], sun: [0.3, 0.7, -0.6], night: true,
    blast: { l: -23, r: 23, t: 19, b: -12 },
    plats: [
      { x0: -9.5, x1: 9.5, y: 0, h: 4, solid: true, ledge: true },
      { x0: -7.2, x1: -3.6, y: 3.0 },
      { x0: 3.6, x1: 7.2, y: 3.0 },
      { x0: -2.2, x1: 2.2, y: 4.6, h: 0.9, solid: true, ledge: false, crypt: true },
    ],
    hands: { every: 520, warn: 70 },
    spawns: [[-6, 0], [6, 0], [-3, 0], [3, 0], [0, 4.6], [-5.4, 3], [5.4, 3], [-8.5, 0], [8.5, 0], [0, 0]],
    zones: [[0, 0, 4], [0, 4.6, 4.2], [-5.4, 3, 3.4], [5.4, 3, 3.4], [-7, 0, 4]],
  },
  {
    key: 'forge', name: 'Forge Depths', blurb: 'Torchlit dungeon over lava. Grates blast fire columns on a timer.',
    theme: 'forge', sky: ['#1a0d0a', '#3a1a10', '#ff5a1f'], sun: [0.2, 0.9, 0.4], night: true,
    blast: { l: -22, r: 22, t: 18, b: -11 },
    plats: [
      { x0: -8.5, x1: 8.5, y: 0, h: 5, solid: true, ledge: true },
      { x0: -5.5, x1: -1.5, y: 3.4 },
      { x0: 1.5, x1: 5.5, y: 3.4 },
    ],
    geysers: { xs: [-5.6, 5.6, 0], every: 600, warn: 90, dur: 70 },
    spawns: [[-5, 0], [5, 0], [-2, 0], [2, 0], [-3.5, 3.4], [3.5, 3.4], [-7.5, 0], [7.5, 0], [0, 0], [0, 3.4]],
    zones: [[0, 0, 4.5], [-3.5, 3.4, 3.8], [3.5, 3.4, 3.8], [-6, 0, 4], [6, 0, 4]],
  },
  {
    key: 'mars', name: 'Red Dust Outpost', blurb: 'Low gravity Mars base. Floaty jumps and a cargo lift that roams.',
    theme: 'mars', sky: ['#3d1d33', '#c3563a', '#ffb07a'], sun: [-0.6, 0.6, 0.4], grav: 0.78,
    blast: { l: -25, r: 25, t: 21, b: -12 },
    plats: [
      { x0: -10, x1: -1.2, y: 0, h: 3.5, solid: true, ledge: true },
      { x0: 1.2, x1: 10, y: 0, h: 3.5, solid: true, ledge: true },
      { x0: -1.6, x1: 1.6, y: 2.2, move: { ax: 7.5, ay: 2.2, period: 720, path: 'oval' } },
      { x0: -7.5, x1: -4.5, y: 4.4 },
      { x0: 4.5, x1: 7.5, y: 4.4 },
    ],
    spawns: [[-5, 0], [5, 0], [-8, 0], [8, 0], [-3, 0], [3, 0], [-6, 4.4], [6, 4.4], [-9, 0], [9, 0]],
    zones: [[-5.5, 0, 4], [5.5, 0, 4], [-6, 4.4, 3], [6, 4.4, 3]],
  },
  {
    key: 'bridge', name: 'Drawbridge Keep', blurb: 'Two towers and a pit. The drawbridge rises and falls between them.',
    theme: 'castle', alt: true, icon: '🌉', sky: ['#3a6fd0', '#a8c8f0', '#ffd8a8'], sun: [-0.4, 0.85, 0.35],
    blast: { l: -26, r: 26, t: 19, b: -12 },
    plats: [
      { x0: -12, x1: -4.6, y: 0, h: 4, solid: true, ledge: true },
      { x0: 4.6, x1: 12, y: 0, h: 4, solid: true, ledge: true },
      { x0: -3.4, x1: 3.4, y: 1.0, move: { ax: 0, ay: 1.0, period: 900 } },
      { x0: -10, x1: -6.6, y: 3.6 },
      { x0: 6.6, x1: 10, y: 3.6 },
      { x0: -1.6, x1: 1.6, y: 6.4 },
    ],
    spawns: [[-8, 0], [8, 0], [-6, 0], [6, 0], [-10.5, 0], [10.5, 0], [-8.3, 3.6], [8.3, 3.6], [0, 1.0], [0, 6.4]],
    zones: [[0, 1.0, 4], [-8, 0, 4], [8, 0, 4], [0, 6.4, 3.4]],
  },
  {
    key: 'lifts', name: 'Crypt Lifts', blurb: 'A small crypt roof with two coffin lifts riding up and down beside it.',
    theme: 'graves', alt: true, icon: '⚰️', sky: ['#0e0a26', '#2c1a5a', '#c35a8a'], sun: [-0.3, 0.7, -0.6], night: true,
    blast: { l: -24, r: 24, t: 20, b: -12 },
    plats: [
      { x0: -6, x1: 6, y: 0, h: 4, solid: true, ledge: true },
      { x0: -11, x1: -8, y: 1.5, move: { ax: 0, ay: 2.6, period: 640 } },
      { x0: 8, x1: 11, y: 1.5, move: { ax: 0, ay: 2.6, period: 640, phase: Math.PI / 2 } },
      { x0: -2.6, x1: 2.6, y: 3.6 },
    ],
    hands: { every: 620, warn: 70 },
    spawns: [[-4, 0], [4, 0], [-1.5, 0], [1.5, 0], [0, 3.6], [-9.5, 1.5], [9.5, 1.5], [-5, 0], [5, 0], [0, 0]],
    zones: [[0, 0, 4], [0, 3.6, 4], [-9.5, 1.5, 3], [9.5, 1.5, 3]],
  },
  {
    key: 'steps', name: 'Magma Steps', blurb: 'A raised altar between two lower floors. Fire grates guard the corners.',
    theme: 'forge', alt: true, icon: '🌋', sky: ['#1a0a08', '#40160c', '#ff7a2a'], sun: [-0.2, 0.9, 0.4], night: true,
    blast: { l: -24, r: 24, t: 19, b: -11 },
    plats: [
      { x0: -2.6, x1: 2.6, y: 1.6, h: 5, solid: true, ledge: true },
      { x0: -10.5, x1: -2.6, y: 0, h: 4, solid: true, ledge: true },
      { x0: 2.6, x1: 10.5, y: 0, h: 4, solid: true, ledge: true },
      { x0: -8.4, x1: -5, y: 3.6 },
      { x0: 5, x1: 8.4, y: 3.6 },
    ],
    geysers: { xs: [-8.6, 8.6, -4.4, 4.4], every: 620, warn: 90, dur: 70 },
    spawns: [[-6, 0], [6, 0], [0, 1.6], [-1.5, 1.6], [1.5, 1.6], [-9, 0], [9, 0], [-6.7, 3.6], [6.7, 3.6], [-4, 0]],
    zones: [[0, 1.6, 4.5], [-6.5, 0, 4], [6.5, 0, 4], [-6.7, 3.6, 3], [6.7, 3.6, 3]],
  },
  {
    key: 'grid', name: 'Training Grid', blurb: 'One flat platform, no hazards. Pure skill.',
    theme: 'grid', sky: ['#1c2a4a', '#3d5a8c', '#9cc3ff'], sun: [0.35, 0.85, 0.4],
    blast: { l: -22, r: 22, t: 18, b: -11 },
    plats: [{ x0: -10, x1: 10, y: 0, h: 3, solid: true, ledge: true }],
    spawns: [[-6, 0], [6, 0], [-3, 0], [3, 0], [-8, 0], [8, 0], [-1, 0], [1, 0], [-4.5, 0], [4.5, 0]],
    zones: [[0, 0, 4.5], [-6, 0, 4], [6, 0, 4]],
  },
];

export const STAGE_BY_KEY = Object.fromEntries(STAGES.map((s) => [s.key, s]));

// position of a moving platform at frame t
export function platOffset(p, t) {
  const m = p.move;
  if (!m) return [0, 0];
  const ph = (t / m.period) * Math.PI * 2 + (m.phase || 0);
  if (m.path === 'oval') return [Math.sin(ph) * m.ax, (Math.cos(ph) * 0.5 + 0.5) * m.ay];
  return [Math.sin(ph) * m.ax, Math.sin(ph * 2) * m.ay];
}
