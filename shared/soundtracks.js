// Original soundtracks for every game, played by music.js.
// All of it is composed here (chords, grooves, seeded melodies) and synthesized live,
// so nothing is sampled or borrowed from existing recordings.
//
// Styles follow what the players actually listen to (Dec 2026 listening history):
// reggaeton / Latin trap first, then rap and trap, moody R&B and house. Every track
// is an original piece in that style, not a cover or copy of any song.
//
// Pattern strings run in 16th notes (16 = one bar, 32 = two bars):
//   drums:   X loud, x normal, o soft, - ghost, . rest, r/t/q = roll of 2/3/4 hits
//   bass/arp: 0 1 2 = root/third/fifth (3+ climbs an octave), o = octave root,
//            f = fifth below, s = seventh, a = approach note to next chord, _ = hold
//   chords:  X/x/o = hit, _ = hold
// A part with e:N only plays in sections of energy N or more. Energy 4 parts only
// appear in the final-seconds stretch, when tension.js speeds the music up.

const FOUR = 'X...X...X...X...';
// reggaeton "dembow": kick on every beat, snare/rim on the off-16ths
const DEM_K = 'X...X...X...X...', DEM_S = '...x..x....x..x.', DEM_S2 = '...x..x.x..x..x.';
// trap (half-time: clap on beat 3), with hi-hat rolls
const TRAP_K1 = 'X.........X.....', TRAP_K2 = 'X......X..X..x..';
const CLAP3 = '........X.......';
const HAT8 = 'x.x.x.x.x.x.x.x.', HATROLL = 'x.x.x.x.x.x.rtx.', HATROLL2 = 'x.xrx.x.x.tqx.xr';
// house
const OFFHAT = '..x...x...x...x.';

// ------------------------------------------------------------------ BOXFIRE: rage trap / dark trap
const boxfire = {
  menu: {
    id: 'bf-menu', title: 'Night Shift', genre: 'Dark R&B', bpm: 132, key: 53, scale: 'minor', verb: 0.5,
    prog: { A: [0, 0, 5, 5, 3, 3, 4, 4], B: [5, 5, 3, 3, 0, 0, 6, 6] },
    form: [['A', 8, 1], ['A', 8, 2], ['B', 8, 2]],
    lead: { density: 0.3, start: 4, maxLen: 10 },
    tracks: [
      { c: 'warm', p: 'x_______________________________', voicing: 'seventh', verb: 0.5, vol: 0.9 },
      { c: 'epiano', p: 'x.......x___....', voicing: 'seventh', delay: 0.25, verb: 0.35 },
      { b: '808', p: '0_______..0_____', e: 1, glide: 1 },
      { d: 'kick', p: TRAP_K1, e: 2, vol: 0.8 },
      { d: 'snap', p: CLAP3, e: 2, vol: 0.9, verb: 0.3 },
      { d: 'hat', p: { 1: '..x...x...x...x.', 2: HATROLL }, vol: 0.6, pan: 0.2 },
      { m: 'bell', e: 1, oct: 1, verb: 0.5, delay: 0.35, v: 0.8 },
    ],
  },
  play: [{
    id: 'bf-rage', title: 'Rage Mode', genre: 'Rage trap', bpm: 152, key: 50, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 0, 5, 6], B: [5, 6, 0, 4], C: [3, 3, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['C', 4, 1], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.55, sync: 0.6, start: 4, stacc: 0.35 },
    tracks: [
      { c: 'pad', p: 'x_______________________________', e: 1, max: 2, cut: 900, duck: true, vol: 0.8, verb: 0.4 },
      { d: 'kick', p: { 2: TRAP_K1, 3: TRAP_K2 }, vol: 1 },
      { d: 'clap', p: { 2: CLAP3 }, vol: 0.9 },
      { d: 'snare', p: { 3: '........X.....x.' }, vol: 0.5 },
      { d: 'hat', p: { 1: HAT8, 2: HATROLL, 3: HATROLL2, 4: 'xrxrxtxrxrxqxrxt' }, vol: 0.75, pan: 0.2 },
      { b: '808', p: { 1: '0_______________', 2: '0_______..0_0___', 3: '0_____0_..o_0_f_' }, duck: true, glide: 1, dist: 1 },
      { m: 'supersaw', e: 2, oct: 1, verb: 0.3, delay: 0.25, v: 0.9 },
      { a: 'glock', p: '0.2.o.2.0.2.o.2.', e: 3, oct: 2, delay: 0.3, pan: -0.3, vol: 0.7 },
    ],
  }, {
    id: 'bf-hollow', title: 'Hollow Point', genre: 'Dark trap', bpm: 140, key: 52, scale: 'harmonic', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 0, 5, 4], B: [5, 3, 4, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 1], ['B', 8, 3]],
    lead: { density: 0.45, sync: 0.5, start: 2, lo: -2, hi: 9 },
    tracks: [
      { c: 'choir', p: 'x_______________', e: 1, verb: 0.5, vol: 0.7 },
      { d: 'kick', p: { 2: 'X.........X.....', 3: 'X.....X...X..X..' } },
      { d: 'clap', p: { 2: CLAP3 }, vol: 0.85, verb: 0.2 },
      { d: 'hat', p: { 1: HAT8, 2: HATROLL, 3: HATROLL2 }, vol: 0.7 },
      { d: 'perc', p: '...x.......x..x.', e: 3, vol: 0.5, pan: 0.3 },
      { b: '808', p: { 1: '0_______________', 2: '0_______..0_____', 3: '0_____0_..0_a___' }, duck: true, glide: 1 },
      { m: 'bell', e: 1, oct: 1, delay: 0.3, verb: 0.3, v: 0.9 },
      { c: 'strings', p: { 3: 'x_______x_______' }, cut: 2400, vol: 0.7 },
      { a: 'pluck', p: '0o2o0o2o1o2o0o2o', e: 4, oct: 1, delay: 0.2, vol: 0.7 },
    ],
  }],
};

// ------------------------------------------------------------------ SHARDFALL: reggaeton
const shardfall = {
  menu: {
    id: 'sf-menu', title: 'Malecón Idle', genre: 'Slow reggaeton', bpm: 88, key: 55, scale: 'minor', verb: 0.45,
    prog: { A: [0, 5, 2, 6], B: [3, 4, 0, 0] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.4, sync: 0.5, start: 4 },
    tracks: [
      { c: 'epiano', p: 'x.....x___......', voicing: 'seventh', verb: 0.35 },
      { b: 'sub', p: '0..0..0.0..0..0.', vol: 1 },
      { d: 'kick', p: DEM_K, e: 1, vol: 0.6 },
      { d: 'rim', p: DEM_S, e: 1, vol: 0.8 },
      { d: 'shaker', p: 'x.x.x.x.x.x.x.x.', e: 2, vol: 0.6 },
      { m: 'keys', e: 2, oct: 1, verb: 0.4, delay: 0.25, v: 0.8 },
    ],
  },
  play: [{
    id: 'sf-perreo', title: 'Perreo Protocol', genre: 'Reggaeton', bpm: 96, key: 57, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 5, 2, 6], B: [5, 6, 0, 0], C: [3, 4, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['C', 4, 2], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.55, sync: 0.6, start: 4, stacc: 0.35 },
    tracks: [
      { d: 'kick', p: { 1: 'X.......X.......', 2: DEM_K } },
      { d: 'snare', p: { 2: DEM_S, 3: DEM_S2 }, vol: 0.75 },
      { d: 'hat', p: { 1: HAT8, 3: 'x.xxx.xxx.xxx.xr' }, vol: 0.6, pan: 0.25 },
      { d: 'conga', p: { 3: '..x..x.x..x..x..' }, vol: 0.7, pan: -0.3 },
      { b: '808', p: { 1: '0_______0_______', 2: '0..0..0.0..0..0.' }, duck: true, sus: 0.5 },
      { c: 'pluck', p: { 2: '..x..x....x..x..' }, voicing: 'triad', vol: 1.2, delay: 0.2 },
      { m: 'lead', e: 2, oct: 1, verb: 0.25, delay: 0.25, v: 0.85, cut: 2800 },
      { c: 'pad', p: { 3: 'x_______________' }, cut: 1600, verb: 0.4, duck: true },
      { m: 'brass', e: 4, oct: 0, v: 0.7, harm: true },
    ],
  }, {
    id: 'sf-neon', title: 'Neón Bounce', genre: 'Latin trap', bpm: 140, key: 53, scale: 'phrygian', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 1, 0, 6], B: [5, 6, 0, 1] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 1], ['B', 8, 3]],
    lead: { density: 0.5, sync: 0.6, start: 2 },
    tracks: [
      { d: 'kick', p: { 2: TRAP_K2 }, vol: 1 },
      { d: 'clap', p: { 2: CLAP3 }, vol: 0.85 },
      { d: 'hat', p: { 1: HAT8, 2: HATROLL, 3: HATROLL2 }, vol: 0.65, pan: 0.2 },
      { d: 'rim', p: { 3: DEM_S }, vol: 0.6, pan: -0.2 },
      { b: '808', p: { 1: '0_______________', 2: '0_______..0_0___', 3: '0_____0_..o_0_a_' }, duck: true, glide: 1 },
      { c: 'pad', p: 'x_______________', e: 1, duck: true, cut: 1300, verb: 0.4 },
      { m: 'keys', e: 2, oct: 1, v: 0.9, verb: 0.3, delay: 0.25 },
      { a: 'glock', p: '0.2.o.2.1.2.o.2.', e: 4, oct: 2, vol: 0.7 },
    ],
  }],
};

// ------------------------------------------------------------------ WOBBLE RUSH: house + reggaeton-pop party
const wobble = {
  menu: {
    id: 'wr-menu', title: 'Pool Party', genre: 'Chill house', bpm: 118, key: 60, scale: 'major', verb: 0.35,
    prog: { A: [0, 3, 5, 4], B: [3, 4, 1, 4] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.45, start: 4, stacc: 0.3 },
    tracks: [
      { d: 'kick', p: FOUR, vol: 0.6 },
      { d: 'ohat', p: OFFHAT, e: 2, vol: 0.6 },
      { d: 'shaker', p: 'x.xox.xox.xox.xo', vol: 0.6, pan: 0.3 },
      { b: 'pluckbass', p: '..0...0...0...0o', duck: true, cut: 1400 },
      { c: 'keys', p: 'x.....x.....x...', voicing: 'seventh', duck: true },
      { m: 'steel', e: 1, oct: 1, verb: 0.3, delay: 0.2 },
    ],
  },
  play: [{
    id: 'wr-jelly', title: 'Jelly Bounce', genre: 'Funky house', bpm: 124, key: 58, scale: 'major', fill: 'clap', loopFrom: 1,
    prog: { A: [0, 4, 5, 3], B: [3, 4, 0, 5] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.5, start: 4, stacc: 0.45 },
    tracks: [
      { d: 'kick', p: FOUR },
      { d: 'clap', p: { 2: '....x.......x...' }, vol: 0.8 },
      { d: 'ohat', p: OFFHAT, vol: 0.8 },
      { d: 'hat', p: { 3: 'x.xxx.xxx.xxx.xx' }, vol: 0.5, pan: 0.3 },
      { b: 'slap', p: { 1: '0.o.0.o.0.o.0.o.', 3: '0.o.0.o.0.o.0ao.' }, duck: true },
      { c: 'organ', p: '..x..x....x..x..', e: 2, duck: true },
      { m: 'whistle', e: 2, max: 2, oct: 1, v: 0.75, verb: 0.2 },
      { m: 'brass', e: 3, oct: 1, v: 0.8, harm: true, verb: 0.2 },
      { a: 'marimba', p: '0121o1210121o121', e: 4, oct: 1, pan: -0.3 },
    ],
  }, {
    id: 'wr-hop', title: 'Hopscotch Perreo', genre: 'Reggaeton pop', bpm: 98, key: 55, scale: 'major', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 4, 5, 3], B: [3, 4, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.6, sync: 0.5, start: 4, stacc: 0.3 },
    tracks: [
      { d: 'kick', p: DEM_K },
      { d: 'snare', p: { 1: DEM_S, 3: DEM_S2 }, vol: 0.7 },
      { d: 'shaker', p: 'x.xox.xox.xox.xo', vol: 0.7, pan: 0.25 },
      { d: 'conga', p: '..x..x.x..x..x..', e: 2, vol: 0.6, pan: -0.25 },
      { b: 'sub', p: '0..0..0.0..0..0.' },
      { a: 'marimba', p: { 1: '.2.1.2.1.2.1.2.1', 3: '0212o2120212o212' }, oct: 0, pan: -0.2 },
      { m: 'steel', e: 1, oct: 1, verb: 0.25, delay: 0.15 },
      { c: 'warm', p: 'x_______________', e: 3, cut: 2200, vol: 0.7 },
    ],
  }, {
    id: 'wr-tumble', title: 'Tumble Trap', genre: 'Bouncy trap', bpm: 140, key: 57, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 4, 0, 4], B: [5, 2, 6, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.5, start: 4, stacc: 0.6 },
    tracks: [
      { d: 'kick', p: { 1: TRAP_K1, 2: TRAP_K2 } },
      { d: 'clap', p: CLAP3, vol: 0.8 },
      { d: 'hat', p: { 1: HAT8, 2: HATROLL, 3: HATROLL2 }, vol: 0.65 },
      { b: '808', p: '0_____0_..0_____', glide: 1, duck: true },
      { a: 'pluck', p: '..1...1...1...1.', oct: 0, cut: 2500 },
      { m: 'glock', e: 1, max: 2, oct: 1, delay: 0.2 },
      { m: 'brass', e: 3, oct: 1, v: 0.8 },
      { a: 'marimba', p: '0212021202120212', e: 4, oct: 1 },
    ],
  }, {
    id: 'wr-summit', title: 'Summit Drop', genre: 'Big-room house', bpm: 128, key: 60, scale: 'major', fill: 'snare', loopFrom: 1,
    prog: { A: [5, 3, 0, 4], B: [5, 3, 0, 4] },
    form: [['A', 4, 2], ['A', 8, 3], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.5, start: 4 },
    tracks: [
      { d: 'kick', p: FOUR },
      { d: 'clap', p: '....x.......x...', vol: 0.85 },
      { d: 'ohat', p: OFFHAT, vol: 0.8 },
      { d: 'snare', p: { 4: 'x.x.x.x.xxxxxxxx' }, vol: 0.5 },
      { b: 'pluckbass', p: '..0...0...0...0.', duck: true, cut: 1800 },
      { c: 'pad', p: 'x_______________', duck: true, cut: 2000, verb: 0.3 },
      { m: 'supersaw', oct: 1, v: 0.85, verb: 0.3, delay: 0.2 },
      { a: 'steel', p: '0.1.2.o.2.1.0.1.', e: 3, oct: 1, pan: 0.3, vol: 0.8 },
    ],
  }],
};

// ------------------------------------------------------------------ TURBO GOAL: stadium reggaeton / Latin trap
const turbo = {
  menu: {
    id: 'tg-menu', title: 'Warm-Up Lap', genre: 'Stadium house', bpm: 122, key: 52, scale: 'major', verb: 0.4,
    prog: { A: [0, 4, 5, 3], B: [3, 4, 0, 0] },
    form: [['A', 8, 1], ['A', 8, 2], ['B', 8, 2]],
    lead: { density: 0.4, start: 4 },
    tracks: [
      { d: 'kick', p: FOUR, e: 2, vol: 0.75 },
      { d: 'clap', p: '....x.......x...', e: 2, vol: 0.7, verb: 0.3 },
      { d: 'ohat', p: OFFHAT, e: 2, vol: 0.6 },
      { c: 'pad', p: 'x_______________', cut: 1800, duck: true, verb: 0.4 },
      { a: 'pluck', p: '0.1.2.1.0.1.2.1.', oct: 1, delay: 0.3 },
      { b: 'sub', p: '..0...0...0...0.', duck: true },
      { m: 'lead', e: 2, oct: 1, verb: 0.3 },
    ],
  },
  play: [{
    id: 'tg-anthem', title: 'Kickoff Perreo', genre: 'Stadium reggaeton', bpm: 100, key: 52, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 5, 2, 6], B: [3, 4, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 1], ['B', 8, 3]],
    lead: { density: 0.45, start: 4 },
    tracks: [
      { d: 'kick', p: { 1: 'X.......X.......', 2: DEM_K } },
      { d: 'snare', p: { 2: DEM_S, 3: DEM_S2 }, vol: 0.8 },
      { d: 'clap', p: { 3: '....X.......X...' }, vol: 0.6, verb: 0.3 },
      { d: 'hat', p: { 2: HAT8 }, vol: 0.6 },
      { d: 'conga', p: { 3: '..x..x.x..x..x..' }, vol: 0.6, pan: 0.3 },
      { b: '808', p: { 1: '0_______0_______', 2: '0..0..0.0..0..0.' }, duck: true, sus: 0.5 },
      { c: 'stab', p: { 2: '..x..x....x..x..' }, voicing: 'triad', delay: 0.2 },
      { m: 'brass', e: 2, oct: 1, verb: 0.25, harm: true },
      { c: 'choir', p: { 3: 'x_______________' }, vol: 0.7, verb: 0.4 },
    ],
  }, {
    id: 'tg-overtime', title: 'Overtime Rush', genre: 'Latin trap', bpm: 142, key: 50, scale: 'harmonic', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 0, 5, 4], B: [3, 4, 5, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.55, sync: 0.6, start: 4, stacc: 0.4 },
    tracks: [
      { d: 'kick', p: { 1: TRAP_K1, 2: TRAP_K2 } },
      { d: 'clap', p: { 2: CLAP3 }, vol: 0.85 },
      { d: 'hat', p: { 1: HAT8, 2: HATROLL, 3: HATROLL2 }, vol: 0.7 },
      { d: 'rim', p: { 3: DEM_S }, vol: 0.6 },
      { b: '808', p: { 1: '0_______________', 2: '0_____0_..0_a___' }, glide: 1, duck: true },
      { m: 'keys', e: 2, oct: 1, verb: 0.25, delay: 0.2 },
      { c: 'pad', p: 'x_______________', e: 1, max: 1, cut: 900 },
      { a: 'supersaw', p: { 4: '0.2.o.2.0.2.o.2.' }, oct: 1, vol: 0.7 },
    ],
  }],
};

// ------------------------------------------------------------------ KART: R&B + house
const kart = {
  menu: {
    id: 'kt-menu', title: 'Pit Stop', genre: 'Moody R&B', bpm: 128, key: 53, scale: 'minor', verb: 0.5,
    prog: { A: [5, 5, 3, 3, 0, 0, 4, 4], B: [3, 3, 4, 4, 5, 5, 6, 6] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.35, sync: 0.5, start: 4, maxLen: 10 },
    tracks: [
      { c: 'epiano', p: 'x_______x___....', voicing: 'seventh', verb: 0.35 },
      { b: '808', p: '0_______..0_____', glide: 1 },
      { d: 'kick', p: TRAP_K1, e: 2, vol: 0.7 },
      { d: 'snap', p: CLAP3, e: 2, vol: 0.9, verb: 0.3 },
      { d: 'hat', p: '..x...x...x.rtx.', vol: 0.55 },
      { m: 'bell', oct: 1, verb: 0.4, delay: 0.3, v: 0.8 },
    ],
  },
  play: [{
    id: 'kt-boulevard', title: 'Neon Boulevard', genre: 'Funky house', bpm: 122, key: 50, scale: 'dorian', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 3, 0, 3], B: [5, 6, 4, 3] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.5, sync: 0.5, start: 4 },
    tracks: [
      { d: 'kick', p: { 1: FOUR } },
      { d: 'clap', p: { 2: '....x.......x...' }, vol: 0.75 },
      { d: 'ohat', p: OFFHAT, vol: 0.8 },
      { d: 'hat', p: { 3: 'x.xxx.xxx.xxx.xx' }, vol: 0.5, pan: 0.3 },
      { b: 'slap', p: { 1: '0.o.0.o.0.o.0.o.', 3: '0.o.0.o.0.o.0ao.' }, duck: true },
      { c: 'organ', p: { 2: '..x..x....x..x..' }, duck: true },
      { m: 'keys', e: 2, oct: 1, verb: 0.2, delay: 0.2 },
      { m: 'brass', e: 3, oct: 1, harm: true, verb: 0.2, v: 0.7 },
      { d: 'cowbell', p: { 4: 'x.x...x.x.x...x.' }, pan: 0.3 },
    ],
  }, {
    id: 'kt-sunset', title: 'Sunset Drift', genre: 'Reggaeton R&B', bpm: 92, key: 55, scale: 'major', fill: 'snare', loopFrom: 1,
    prog: { A: [3, 2, 5, 0], B: [3, 4, 2, 5] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.55, sync: 0.55, start: 4 },
    tracks: [
      { d: 'kick', p: DEM_K, vol: 0.9 },
      { d: 'rim', p: { 1: DEM_S, 3: DEM_S2 }, vol: 0.8 },
      { d: 'hat', p: HAT8, vol: 0.5 },
      { b: 'sub', p: '0..0..0.0..0..0.' },
      { c: 'epiano', p: { 1: 'x_______________', 2: '..x...x...x...x_' }, voicing: 'seventh', verb: 0.25 },
      { m: 'supersaw', e: 2, oct: 1, cut: 3500, verb: 0.3, delay: 0.2, v: 0.8 },
      { a: 'glock', p: { 4: '0.2.o.2.0.2.o.2.' }, oct: 1 },
    ],
  }],
};

// ------------------------------------------------------------------ CROWN SNATCH: royal Latin trap
// Brass fanfares and harpsichord over Latin-trap 808s and dembow rims. The match beat
// (every piece strikes on it) is two beats of these 132 bpm tracks.
const crown = {
  menu: {
    id: 'cs-menu', title: 'Velvet Throne', genre: 'Moody R&B', bpm: 66, key: 56, scale: 'minor', verb: 0.5,
    prog: { A: [0, 5, 3, 4], B: [5, 3, 0, 4] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.35, sync: 0.5, start: 4 },
    tracks: [
      { c: 'epiano', p: 'x.......x___....', voicing: 'seventh', verb: 0.4 },
      { b: '808', p: '0_______0___..0_', duck: true, glide: 1, vol: 0.9 },
      { d: 'boom', p: 'X.......X.......', e: 1, vol: 0.6 },
      { d: 'rim', p: DEM_S, e: 2, vol: 0.5 },
      { d: 'hat', p: HAT8, e: 2, vol: 0.4, pan: 0.2 },
      { a: 'harpsi', p: '0...2...o...2...', e: 2, oct: 1, verb: 0.4, vol: 0.6, pan: -0.25 },
      { m: 'keys', e: 2, oct: 1, verb: 0.45, delay: 0.3, v: 0.75 },
    ],
  },
  play: [{
    id: 'cs-jaque', title: 'Jaque al Rey', genre: 'Latin trap', bpm: 132, key: 50, scale: 'harmonic', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 5, 3, 4], B: [0, 3, 5, 4], C: [5, 5, 4, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['C', 4, 2], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.5, sync: 0.6, start: 4 },
    tracks: [
      { d: 'kick', p: { 1: 'X.......X.......', 2: TRAP_K2 }, vol: 1 },
      { d: 'clap', p: { 2: CLAP3 }, vol: 0.85 },
      { d: 'rim', p: { 2: DEM_S, 3: DEM_S2 }, vol: 0.55, pan: -0.2 },
      { d: 'hat', p: { 1: HAT8, 2: HATROLL, 3: HATROLL2 }, vol: 0.6, pan: 0.2 },
      { b: '808', p: { 1: '0_______________', 2: '0_______..0_0___', 3: '0_____0_..o_0_a_' }, duck: true, glide: 1 },
      { a: 'harpsi', p: { 2: '0.2.o.2.1.2.o.2.', 3: '0212o2120212o212' }, oct: 0, verb: 0.25, pan: -0.3, vol: 0.8 },
      { c: 'brass', p: { 3: 'X.....x...X.....' }, voicing: 'triad', vol: 0.55 },
      { m: 'lead', e: 2, oct: 1, verb: 0.25, delay: 0.25, v: 0.8, cut: 2600 },
      { c: 'pad', p: 'x_______________', e: 1, duck: true, cut: 1300, verb: 0.4 },
      { m: 'brass', e: 4, oct: 1, harm: true, v: 0.7 },
    ],
  }, {
    id: 'cs-corona', title: 'Corona Robada', genre: 'Royal reggaeton', bpm: 132, key: 55, scale: 'minor', fill: 'taiko', loopFrom: 1,
    prog: { A: [0, 5, 2, 6], B: [5, 6, 0, 0], C: [3, 4, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['C', 4, 2], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.55, sync: 0.6, start: 4, stacc: 0.35 },
    tracks: [
      { d: 'kick', p: { 1: 'X.......X.......', 2: 'X.......X.......' } },
      { d: 'snare', p: { 2: '......x.......x.', 3: '...x..x.......x.' }, vol: 0.7 },
      { d: 'hat', p: { 1: HAT8, 3: 'x.xxx.xxx.xxx.xr' }, vol: 0.55, pan: 0.25 },
      { d: 'conga', p: { 2: '..x..x.x..x..x..' }, vol: 0.6, pan: -0.3 },
      { d: 'taiko', p: { 3: 'x.......x..x....' }, vol: 0.45, verb: 0.3 },
      { b: '808', p: { 1: '0_______0_______', 2: '0_____0_..0_____' }, duck: true, sus: 0.5 },
      { c: 'stab', p: { 2: '..x.....x..x....' }, voicing: 'triad', delay: 0.25, vol: 0.75 },
      { a: 'glock', p: '0.2.o.2.1.2.o.2.', e: 3, oct: 2, vol: 0.5 },
      { m: 'flute', e: 2, oct: 1, verb: 0.3, delay: 0.2 },
      { c: 'strings', p: { 3: 'x_______________' }, cut: 2400, verb: 0.35, vol: 0.7 },
    ],
  }],
};

const longshot = {
  menu: {
    id: 'ls-menu', title: 'Countdown Glow', genre: 'Space lo-fi', bpm: 80, key: 52, scale: 'lydian', verb: 0.5,
    prog: { A: [0, 3, 5, 4], B: [5, 3, 0, 4] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.32, start: 4 },
    tracks: [
      { c: 'pad', p: 'x_______________', verb: 0.55, vol: 0.75 },
      { a: 'glock', p: '0.2.4.2.0.2.4.2.', oct: 1, verb: 0.4, delay: 0.35, vol: 0.55 },
      { b: 'sub', p: '0_______0_______', e: 1, vol: 0.7 },
      { d: 'kick', p: 'X.......X..x....', e: 2, vol: 0.5 },
      { d: 'snap', p: '....x.......x...', e: 2, vol: 0.4 },
      { d: 'shaker', p: '..x...x...x...x.', e: 2, vol: 0.35 },
      { m: 'bell', oct: 1, verb: 0.45, delay: 0.3 },
    ],
  },
  play: [{
    id: 'ls-think', title: 'Thinking Orbit', genre: 'Quiz synthwave', bpm: 96, key: 50, scale: 'dorian', verb: 0.4, loopFrom: 1,
    prog: { A: [0, 5, 3, 4], B: [3, 4, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 2], ['A', 8, 3]],
    lead: { density: 0.28, start: 2 },
    tracks: [
      { c: 'epiano', p: 'x.....x.....x...', verb: 0.35, vol: 0.7 },
      { a: 'pluck', p: '0.2.1.2.0.2.1.2.', oct: 1, delay: 0.3, vol: 0.5 },
      { b: 'pluckbass', p: '0...0...0..00...', e: 1, vol: 0.75 },
      { d: 'kick', p: 'X.......X.......', e: 2, vol: 0.55 },
      { d: 'rim', p: '....x.......x...', e: 2, vol: 0.45 },
      { d: 'hat', p: '..x...x...x...x.', e: 2, vol: 0.4 },
      { m: 'keys', e: 3, oct: 1, verb: 0.35, delay: 0.25 },
    ],
  }],
};

// ------------------------------------------------------------------ POP OFF: bubblegum city-pop funk
// Marimba, clav and slap bass that bounce like balloons; the match tracks speed up with
// the turn timer (setRate) so late, short turns feel as tense as they are.
const popoff = {
  menu: {
    id: 'po-menu', title: 'Party Balloons', genre: 'City pop', bpm: 104, key: 57, scale: 'major', verb: 0.45,
    prog: { A: [3, 4, 2, 5], B: [3, 4, 0, 0] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.45, sync: 0.55, start: 4 },
    tracks: [
      { c: 'epiano', p: 'x_____x_____x___', voicing: 'seventh', verb: 0.35 },
      { b: 'slap', p: '0..0..o.0..0.ao.', duck: true, vol: 0.8 },
      { d: 'kick', p: 'X.....X...X.....', e: 1, vol: 0.7 },
      { d: 'snap', p: '....X.......X...', e: 2, vol: 0.7, verb: 0.3 },
      { d: 'shaker', p: 'x.xxx.xxx.xxx.xx', e: 2, vol: 0.35, pan: 0.25 },
      { a: 'marimba', p: '0.2.o.2.1.2.o.2.', e: 2, oct: 1, vol: 0.55, pan: -0.25 },
      { m: 'bell', e: 2, oct: 1, verb: 0.35, delay: 0.25, v: 0.75 },
    ],
  },
  play: [{
    id: 'po-quiz', title: 'Quick Thinking', genre: 'Bubblegum funk', bpm: 116, key: 53, scale: 'mixo', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 3, 0, 4], B: [5, 3, 4, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.5, sync: 0.6, start: 4, stacc: 0.4 },
    tracks: [
      { d: 'kick', p: { 1: 'X.......X.......', 2: FOUR } },
      { d: 'clap', p: { 2: '....x.......x...' }, vol: 0.75 },
      { d: 'hat', p: { 1: HAT8, 3: 'x.xxx.xxx.xxx.xr' }, vol: 0.5, pan: 0.25 },
      { d: 'cowbell', p: { 3: '..x...x...x.x...' }, vol: 0.4, pan: -0.3 },
      { b: 'slap', p: { 1: '0.......0.......', 2: '0.o.0.o.0..00.o.', 3: '0.o.0ao.0.o.0ao.' }, duck: true },
      { c: 'clav', p: { 2: '.x..x.x..x..x.x.' }, voicing: 'triad', vol: 0.6 },
      { a: 'marimba', p: { 1: '0.2.o.2.0.2.o.2.' }, oct: 1, vol: 0.55 },
      { m: 'lead', e: 2, oct: 1, verb: 0.2, delay: 0.2, v: 0.8, cut: 2800 },
      { m: 'brass', e: 3, oct: 1, harm: true, v: 0.65 },
    ],
  }, {
    id: 'po-speed', title: 'Speed Round', genre: 'Synth-pop', bpm: 124, key: 56, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [5, 3, 0, 4], B: [5, 6, 3, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.55, sync: 0.5, start: 4 },
    tracks: [
      { d: 'kick', p: { 1: FOUR } },
      { d: 'snare', p: { 2: '....x.......x...' }, vol: 0.7 },
      { d: 'ohat', p: OFFHAT, vol: 0.7 },
      { d: 'hat', p: { 3: 'x.xxx.xxx.xxx.xx' }, vol: 0.45, pan: 0.3 },
      { b: 'pluckbass', p: { 1: '0.0.0.0.0.0.0.0.', 3: '0.0.o.0.0.0.a.0.' }, duck: true },
      { c: 'pad', p: 'x_______________', e: 1, duck: true, cut: 1500, verb: 0.4 },
      { a: 'pluck', p: { 2: '0.2.o.2.1.2.o.2.' }, oct: 1, delay: 0.25, vol: 0.6 },
      { m: 'supersaw', e: 2, oct: 1, cut: 3200, verb: 0.25, delay: 0.2, v: 0.75 },
      { a: 'glock', p: { 3: '0...2...o...2...' }, oct: 2, vol: 0.45 },
    ],
  }],
};


// ------------------------------------------------------------------ THROWDOWN: fight-night boom bap / phonk
const throwdown = {
  menu: {
    id: 'td-menu', title: 'Walkout', genre: 'Boom bap', bpm: 88, key: 50, scale: 'minor', verb: 0.4,
    prog: { A: [0, 0, 5, 4], B: [3, 3, 0, 4] },
    form: [['A', 8, 1], ['A', 8, 2], ['B', 8, 2]],
    lead: { density: 0.3, start: 4, maxLen: 8 },
    tracks: [
      { d: 'kick', p: 'X.....X...X.....', vol: 0.9 },
      { d: 'snare', p: '....X.......X...', vol: 0.8, verb: 0.2 },
      { d: 'hat', p: 'x.x.x.x.x.x.x.xx', vol: 0.45, pan: 0.2 },
      { b: 'sub', p: '0.....0...0.....', duck: true },
      { c: 'epiano', p: 'x_______x_______', voicing: 'seventh', verb: 0.35, delay: 0.2 },
      { m: 'bell', e: 2, oct: 1, verb: 0.4, delay: 0.3, v: 0.7 },
    ],
  },
  play: [{
    id: 'td-phonk', title: 'Corner Pressure', genre: 'Drift phonk', bpm: 130, key: 49, scale: 'phrygian', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 0, 1, 0], B: [5, 1, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.5, sync: 0.5, start: 4, stacc: 0.4 },
    tracks: [
      { d: 'kick', p: { 1: 'X.......X.......', 2: 'X.....X.X.......' } },
      { d: 'clap', p: { 2: '....X.......X...' }, vol: 0.85 },
      { d: 'cowbell', p: { 2: 'x..x..x...x..x..', 3: 'x..x..x.x.x..x.x' }, vol: 0.55, pan: -0.2 },
      { d: 'hat', p: { 1: HAT8, 3: HATROLL }, vol: 0.55, pan: 0.25 },
      { b: '808', p: { 1: '0_______0_______', 2: '0_____0_..0_0___' }, duck: true, glide: 1, dist: 1 },
      { m: 'brass', e: 3, oct: 1, v: 0.8 },
      { a: 'pluck', p: '0.2.1.0.2.1.0.1.', e: 2, oct: 1, delay: 0.2, vol: 0.6 },
    ],
  }, {
    id: 'td-boom', title: 'Twelve Rounds', genre: 'Hard boom bap', bpm: 94, key: 52, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 3, 4, 0], B: [5, 3, 6, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.45, start: 4, stacc: 0.5 },
    tracks: [
      { d: 'kick', p: 'X.....X..X..X...' },
      { d: 'snare', p: '....X.......X..x', vol: 0.9, verb: 0.15 },
      { d: 'hat', p: { 1: 'x.x.x.x.x.x.x.x.', 3: 'x.xxx.x.x.xxx.x.' }, vol: 0.5, pan: 0.2 },
      { b: 'pluckbass', p: '0.....0...0..o..', duck: true },
      { c: 'organ', p: 'x.......x.......', e: 2, duck: true, vol: 0.7 },
      { m: 'brass', e: 2, oct: 1, v: 0.85, harm: true },
      { a: 'marimba', p: { 3: '0.2.o.2.0.2.o.2.' }, oct: 1, vol: 0.5 },
    ],
  }],
};

export const SOUNDTRACKS = { throwdown, boxfire, shardfall, 'wobble-rush': wobble, 'turbo-goal': turbo, kart, crown, longshot, popoff };

// Flat list for the jukebox page.
export function allSongs() {
  const out = [];
  const add = (game, song, role) => out.push({ game, role, song });
  for (const [game, s] of Object.entries(SOUNDTRACKS)) {
    if (s.menu) add(game, s.menu, 'menu');
    for (const p of s.play || []) add(game, p, 'match');
    for (const [stage, p] of Object.entries(s.stages || {})) add(game, p, stage);
  }
  return out;
}
