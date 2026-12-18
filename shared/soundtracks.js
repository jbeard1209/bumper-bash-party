// Original soundtracks for every game, played by music.js.
// All of it is composed here (chords, grooves, seeded melodies) and synthesized live,
// so nothing is sampled or borrowed from existing recordings.
//
// Pattern strings run in 16th notes (16 = one bar, 32 = two bars):
//   drums:   X loud, x normal, o soft, - ghost, . rest
//   bass/arp: 0 1 2 = root/third/fifth (3+ climbs an octave), o = octave root,
//            f = fifth below, s = seventh, a = approach note to next chord, _ = hold
//   chords:  X/x/o = hit, _ = hold
// A part with e:N only plays in sections of energy N or more. Energy 4 parts only
// appear in the final-seconds stretch, when tension.js speeds the music up.

const DNB_K = 'X.........X.....', DNB_K2 = 'X.........X..x..';
const DNB_S = '....X.......X...', DNB_S2 = '....X..-....X.-.';
const FOUR = 'X...X...X...X...';

// ------------------------------------------------------------------ BOXFIRE: drum & bass
const boxfire = {
  menu: {
    id: 'bf-menu', title: 'Standby Glow', genre: 'Liquid drum & bass', bpm: 170, key: 53, scale: 'minor', verb: 0.45,
    prog: { A: [0, 5, 2, 6], B: [3, 0, 5, 4] },
    form: [['A', 8, 1], ['A', 8, 2], ['B', 8, 2], ['A', 8, 1]],
    lead: { density: 0.3, start: 4, maxLen: 8 },
    tracks: [
      { c: 'warm', p: 'x_______________________________', voicing: 'add9', verb: 0.5, vol: 0.9 },
      { c: 'epiano', p: { 1: 'x.....x.........', 2: 'x.....x...x.....' }, voicing: 'seventh', delay: 0.3, verb: 0.3 },
      { b: 'sub', p: '0_______..0_____0_______..2_____', e: 1, vol: 0.9 },
      { d: 'kick', p: DNB_K, e: 2, vol: 0.8 },
      { d: 'snare', p: DNB_S2, e: 2, vol: 0.55, len: 0.08 },
      { d: 'shaker', p: 'x.x.x.x.x.x.x.x.', e: 1, vol: 0.6 },
      { d: 'ride', p: '..x...x...x...x.', e: 2, vol: 0.7 },
      { m: 'bell', e: 1, oct: 1, verb: 0.5, delay: 0.35, v: 0.8 },
    ],
  },
  play: [{
    id: 'bf-voltline', title: 'Voltline', genre: 'Drum & bass', bpm: 174, key: 50, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 0, 5, 6], B: [5, 6, 0, 4], C: [3, 3, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['C', 4, 1], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.55, sync: 0.6, start: 4, stacc: 0.3 },
    tracks: [
      { c: 'pad', p: 'x_______________________________', e: 1, max: 2, cut: 900, duck: true, vol: 0.8, verb: 0.4 },
      { d: 'kick', p: { 2: DNB_K, 3: DNB_K2 }, vol: 1 },
      { d: 'snare', p: { 2: DNB_S, 3: DNB_S2 }, vol: 0.85 },
      { d: 'hat', p: { 1: '..x...x...x...x.', 2: 'x.x.x.x.x.xxx.x.', 4: 'xxxxxxxxxxxxxxxx' }, vol: 0.8, pan: 0.2 },
      { d: 'ohat', p: '..............x.', e: 3, vol: 0.6, pan: -0.2 },
      { b: 'reese', p: { 1: '0_______________', 2: '0_______..0_0___', 3: '0_____0_..0_o_0_' }, duck: true, vol: 1, cut: 480 },
      { c: 'stab', p: '...x.....x......', e: 3, voicing: 'triad', delay: 0.4, vol: 0.9 },
      { m: 'supersaw', e: 3, oct: 1, verb: 0.25, delay: 0.25, v: 0.9 },
      { m: 'lead', e: 2, max: 2, oct: 1, delay: 0.3, v: 0.55 },
      { a: 'acid', p: '0.2.o.2.0.2.o.24', e: 4, oct: 0, cut: 2200, vol: 0.8 },
    ],
  }, {
    id: 'bf-blockbreaker', title: 'Blockbreaker', genre: 'Neurofunk', bpm: 172, key: 52, scale: 'phrygian', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 1, 0, 6], B: [5, 6, 0, 1] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 1], ['B', 8, 3]],
    lead: { density: 0.45, sync: 0.7, start: 2, lo: -2, hi: 9 },
    tracks: [
      { c: 'pad', p: 'x_______________________________', e: 1, max: 1, cut: 700, verb: 0.5 },
      { d: 'kick', p: { 2: DNB_K, 3: 'X.....x...X..x..' } },
      { d: 'snare', p: { 2: DNB_S2, 3: '....X..-.-..X..-' }, vol: 0.85 },
      { d: 'hat', p: { 1: 'x.x.x.x.x.x.x.x.', 3: 'x-x-x-xxx-x-x-xx' }, vol: 0.75 },
      { d: 'rim', p: '.......x.......x', e: 3, vol: 0.5, pan: 0.3 },
      { b: 'wobble', p: { 1: '0_______________', 2: '0_____0_..0_____', 3: '0___0___..o_0_f_' }, duck: true, wob: 2 },
      { m: 'lead', e: 2, oct: 1, delay: 0.3, verb: 0.2, v: 0.8, cut: 2600 },
      { c: 'stab', p: 'x..x..x.........', e: 3, voicing: 'power', oct: -1, vol: 0.8 },
      { a: 'pluck', p: '0o2o0o2o1o2o0o2o', e: 4, oct: 1, delay: 0.2, vol: 0.7 },
    ],
  }],
};

// ------------------------------------------------------------------ SHARDFALL: electro-funk
const FUNK_K = 'X.....x...x.....', FUNK_S = '....X..-.-..X..-';
const shardfall = {
  menu: {
    id: 'sf-menu', title: 'Workshop Idle', genre: 'Lo-fi funk', bpm: 88, key: 55, scale: 'dorian', swing: 0.22, verb: 0.4,
    prog: { A: [0, 3, 0, 3], B: [5, 4, 3, 4] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.4, sync: 0.5, start: 4 },
    tracks: [
      { c: 'epiano', p: 'x.....x___......', voicing: 'seventh', verb: 0.3 },
      { b: 'upright', p: '0.....2...0..a..', vol: 1 },
      { d: 'kick', p: 'X.....x...x.....', vol: 0.65 },
      { d: 'rim', p: '....x.......x...', vol: 0.7 },
      { d: 'hat', p: 'x.x.x.x.x.x.x.xo', vol: 0.6, f: 7000 },
      { m: 'flute', e: 2, oct: 1, verb: 0.4, delay: 0.25, v: 0.7 },
    ],
  },
  play: [{
    id: 'sf-chrome', title: 'Chrome Groove', genre: 'Electro-funk', bpm: 116, key: 57, scale: 'dorian', swing: 0.1, fill: 'snare', loopFrom: 1,
    prog: { A: [0, 3, 0, 3], B: [5, 6, 4, 3], C: [3, 4, 0, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['C', 4, 2], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.6, sync: 0.65, start: 4, stacc: 0.4 },
    tracks: [
      { d: 'kick', p: { 1: FOUR, 2: FUNK_K, 3: 'X.....x...x...x.' } },
      { d: 'snare', p: { 2: FUNK_S }, vol: 0.8 },
      { d: 'clap', p: '....x.......x...', e: 3, vol: 0.7 },
      { d: 'hat', p: { 1: 'x.x.x.x.x.x.x.x.', 2: 'x-x-x-x-x-x-x-xo' }, vol: 0.85, pan: 0.25 },
      { d: 'cowbell', p: '..........x...x.', e: 4, vol: 0.7, pan: -0.3 },
      { b: 'slap', p: { 1: '0.....0...0.....', 2: '0..o..0...0o.a..', 3: '0.0o..0.2.0o.0a.' } },
      { a: 'clav', p: '.x.x..x..x.x..x.', e: 2, oct: 1, vol: 1, pan: -0.25 },
      { c: 'stab', p: { 3: '......x.......x.' }, voicing: 'seventh', vol: 0.9, delay: 0.2 },
      { m: 'talk', e: 2, oct: 1, verb: 0.2, delay: 0.2, v: 0.85 },
      { m: 'brass', e: 4, oct: 0, v: 0.7, harm: true },
    ],
  }, {
    id: 'sf-overclock', title: 'Overclock', genre: 'Electro house', bpm: 124, key: 53, scale: 'mixo', fill: 'clap', loopFrom: 1,
    prog: { A: [0, 6, 3, 0], B: [3, 4, 6, 0] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 1], ['B', 8, 3]],
    lead: { density: 0.5, sync: 0.5, start: 2 },
    tracks: [
      { d: 'kick', p: { 2: FOUR }, vol: 1 },
      { d: 'clap', p: { 2: '....x.......x...' }, vol: 0.8 },
      { d: 'ohat', p: { 1: '..x...x...x...x.' }, vol: 0.8 },
      { d: 'hat', p: { 3: 'xxx.xxx.xxx.xxxx' }, vol: 0.6, pan: 0.2 },
      { b: 'pluckbass', p: { 1: '0_..0_..0_..0_..', 2: '..0...0o..0...0o' }, duck: true, cut: 2000 },
      { c: 'pad', p: 'x_______________', e: 1, duck: true, cut: 1600, verb: 0.4 },
      { a: 'pluck', p: '0.1.2.0.3.2.1.2.', e: 2, oct: 1, delay: 0.35, pan: -0.2, vol: 0.9 },
      { m: 'supersaw', e: 3, oct: 1, v: 0.85, verb: 0.3 },
      { a: 'acid', p: '0000o0000000o0a0', e: 4, oct: -1, cut: 2500, vol: 0.7 },
    ],
  }],
};

// ------------------------------------------------------------------ WOBBLE RUSH: calypso / ska party
const OOM = '0...2...0...2...', SKA = '..x...x...x...x.';
const wobble = {
  menu: {
    id: 'wr-menu', title: 'Jellybean Lounge', genre: 'Island lounge', bpm: 100, key: 60, scale: 'major', swing: 0.18, verb: 0.35,
    prog: { A: [0, 3, 4, 0], B: [5, 3, 1, 4] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.45, start: 4, stacc: 0.3 },
    tracks: [
      { b: 'upright', p: '0.....2.0.....2.' },
      { a: 'marimba', p: '0.1.2.1.0.1.2.o.', oct: 0, pan: -0.3, delay: 0.15 },
      { d: 'shaker', p: 'x.xox.xox.xox.xo', vol: 0.7, pan: 0.3 },
      { d: 'woodblock', p: '..x.....x..x....', e: 2, vol: 0.7 },
      { d: 'kick', p: 'x.......x.......', e: 2, vol: 0.5 },
      { m: 'steel', e: 1, oct: 1, verb: 0.3, delay: 0.2 },
    ],
  },
  play: [{
    id: 'wr-gallop', title: 'Gumdrop Gallop', genre: 'Party ska', bpm: 150, key: 58, scale: 'major', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 4, 5, 3], B: [3, 4, 0, 5] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.5, start: 4, stacc: 0.5 },
    tracks: [
      { d: 'kick', p: { 1: 'X.......X.......', 2: 'X.......X...x...' } },
      { d: 'snare', p: { 2: '....x.......x...', 3: '....x.......x.-.' }, vol: 0.75 },
      { d: 'hat', p: 'x.x.x.x.x.x.x.x.', e: 2, vol: 0.6 },
      { d: 'cowbell', p: 'x.......x.x.....', e: 3, vol: 0.6, pan: 0.3 },
      { d: 'whistle', p: { 4: '..............x.' } },
      { b: 'tuba', p: { 1: OOM, 3: '0...2...0.2.0.a.' } },
      { c: 'skank', p: SKA, e: 1, voicing: 'triad', vol: 1.2 },
      { m: 'whistle', e: 2, max: 2, oct: 1, v: 0.75, verb: 0.2 },
      { m: 'brass', e: 3, oct: 1, v: 0.8, harm: true, verb: 0.2 },
      { a: 'marimba', p: '0121o1210121o121', e: 4, oct: 1, pan: -0.3 },
    ],
  }, {
    id: 'wr-hopscotch', title: 'Hopscotch Hustle', genre: 'Calypso', bpm: 132, key: 55, scale: 'mixo', swing: 0.08, fill: 'snare', loopFrom: 1,
    prog: { A: [0, 6, 3, 0], B: [3, 4, 0, 6] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.6, sync: 0.5, start: 4, stacc: 0.3 },
    tracks: [
      { d: 'kick', p: { 1: 'X..x....X..x....' } },
      { d: 'snare', p: { 2: '....x.......x...' }, vol: 0.6 },
      { d: 'shaker', p: 'x.xox.xox.xox.xo', vol: 0.7, pan: 0.25 },
      { d: 'woodblock', p: '...x..x....x..x.', e: 2, vol: 0.7, pan: -0.25 },
      { b: 'pluckbass', p: '0..0..2.0..0..2.', cut: 1500 },
      { a: 'marimba', p: { 1: '.2.1.2.1.2.1.2.1', 3: '0212o2120212o212' }, oct: 0, pan: -0.2 },
      { m: 'steel', e: 1, oct: 1, verb: 0.25, delay: 0.15 },
      { c: 'warm', p: 'x_______________', e: 3, cut: 2200, vol: 0.7 },
      { d: 'whistle', p: { 4: '......x.......x.' } },
    ],
  }, {
    id: 'wr-tumble', title: 'Tumble March', genre: 'Toy-box march', bpm: 124, key: 57, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 4, 0, 4], B: [5, 2, 6, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.45, start: 4, stacc: 0.6 },
    tracks: [
      { d: 'kick', p: 'X.......X.......' },
      { d: 'snare', p: { 1: '....x.......x...', 2: '....x..o-...x.oo' }, vol: 0.65 },
      { d: 'hat', p: 'x...x...x...x...', e: 2, vol: 0.5 },
      { b: 'tuba', p: '0...f...0...f...' },
      { a: 'pluck', p: '..1...1...1...1.', oct: 0, cut: 2500 },
      { m: 'bell', e: 1, max: 2, oct: 1, delay: 0.2 },
      { m: 'brass', e: 3, oct: 1, v: 0.8 },
      { a: 'marimba', p: '0212021202120212', e: 4, oct: 1 },
    ],
  }, {
    id: 'wr-summit', title: 'Summit Fanfare', genre: 'Big-band party', bpm: 160, key: 60, scale: 'major', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 3, 4, 0], B: [5, 3, 1, 4] },
    form: [['A', 4, 2], ['A', 8, 3], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.5, start: 4 },
    tracks: [
      { d: 'kick', p: 'X.......X.....x.' },
      { d: 'snare', p: { 2: '....x.......x...', 3: '....X...-...X.oo' }, vol: 0.8 },
      { d: 'ride', p: 'x.x.x.x.x.x.x.x.', vol: 0.8 },
      { d: 'cowbell', p: { 4: 'x...x...x...x...' } },
      { b: 'tuba', p: '0.2.0.2.0.2.0.a.' },
      { c: 'skank', p: SKA, vol: 1.2 },
      { m: 'brass', oct: 1, v: 0.85, harm: true, verb: 0.2 },
      { a: 'steel', p: '0.1.2.o.2.1.0.1.', e: 3, oct: 1, pan: 0.3, vol: 0.8 },
    ],
  }],
};

// ------------------------------------------------------------------ BONKFALL: fantasy folk-rock, one flavour per stage
const ROCK_K = 'X.......X.x.....', ROCK_S = '....X.......X...';
const bonkfall = {
  menu: {
    id: 'bk-menu', title: 'Tavern Lights', genre: 'Celtic folk', bpm: 96, key: 50, scale: 'dorian', verb: 0.45,
    prog: { A: [0, 6, 3, 0], B: [5, 6, 0, 0] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.45, start: 4 },
    tracks: [
      { a: 'harp', p: '0.2.o.2.1.2.o.2.', oct: 0, verb: 0.4, pan: -0.2 },
      { c: 'strings', p: 'x_______________', cut: 1800, verb: 0.4, vol: 0.8 },
      { b: 'upright', p: '0.......2.......', e: 2 },
      { d: 'taiko', p: 'x...............', e: 2, vol: 0.6, verb: 0.3 },
      { d: 'shaker', p: '..x...x...x...x.', e: 2, vol: 0.5 },
      { m: 'flute', oct: 1, verb: 0.45, delay: 0.2 },
    ],
  },
  stages: {
    castle: {
      id: 'bk-castle', title: 'Banner Charge', genre: 'Celtic rock', bpm: 138, key: 50, scale: 'mixo', fill: 'taiko', loopFrom: 1,
      prog: { A: [0, 6, 3, 0], B: [3, 4, 6, 0] },
      form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 1], ['B', 8, 3]],
      lead: { density: 0.55, start: 4 },
      tracks: [
        { d: 'kick', p: { 2: ROCK_K, 3: 'X.x.....X.x.x...' } },
        { d: 'snare', p: { 2: ROCK_S }, vol: 0.8 },
        { d: 'hat', p: { 2: 'x.x.x.x.x.x.x.x.' }, vol: 0.6 },
        { d: 'taiko', p: { 1: 'x.......x.......', 3: 'x..x..x.x.......' }, vol: 0.55, verb: 0.3 },
        { c: 'power', p: { 2: 'x_______x___x___', 3: 'x.x.x.x.x.x.x.x.' }, voicing: 'power', oct: -1, mute: 1 },
        { c: 'strings', p: 'x_______________', cut: 2200, verb: 0.3, vol: 0.7 },
        { b: 'pluckbass', p: { 1: '0_______0_______', 2: '0.0.0.0.0.0.0.0.' }, cut: 1500 },
        { m: 'flute', e: 1, max: 2, oct: 1, verb: 0.3 },
        { m: 'brass', e: 3, oct: 1, harm: true, verb: 0.2 },
        { a: 'harp', p: '0212o2120212o212', e: 4, oct: 1, pan: 0.3 },
      ],
    },
    isles: {
      id: 'bk-isles', title: 'Driftwood Isles', genre: 'Sea-shanty folk', bpm: 124, key: 53, scale: 'major', swing: 0.1, fill: 'snare', loopFrom: 1,
      prog: { A: [0, 3, 4, 0], B: [5, 3, 0, 4] },
      form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
      lead: { density: 0.5, start: 4, stacc: 0.3 },
      tracks: [
        { d: 'kick', p: 'X.......X..x....' },
        { d: 'snare', p: { 2: '....x.......x...' }, vol: 0.6 },
        { d: 'shaker', p: 'x.xox.xox.xox.xo', vol: 0.6 },
        { b: 'upright', p: '0...2...0...2.a.' },
        { a: 'marimba', p: '0.1.2.1.o.1.2.1.', oct: 0, pan: -0.3 },
        { m: 'flute', oct: 1, verb: 0.3, delay: 0.15 },
        { m: 'steel', e: 3, oct: 1, v: 0.7, pan: 0.3 },
        { c: 'organ', p: { 4: '..x...x...x...x.' } },
      ],
    },
    graves: {
      id: 'bk-graves', title: 'Lantern Waltz', genre: 'Spooky chamber', bpm: 112, key: 50, scale: 'harmonic', fill: 'tom', loopFrom: 1, verb: 0.5,
      prog: { A: [0, 3, 4, 0], B: [5, 3, 1, 4] },
      form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
      lead: { density: 0.45, start: 4, stacc: 0.4 },
      tracks: [
        { d: 'boom', p: { 1: 'x...............', 2: 'X.....x.X.......' }, verb: 0.3 },
        { d: 'tom', p: { 3: '....x.......x.x.' }, vol: 0.7 },
        { d: 'snap', p: { 2: '....x.......x...' }, vol: 0.6 },
        { b: 'pluckbass', p: '0...f...0...f...', cut: 900 },
        { a: 'harpsi', p: '0.1.2.1.0.1.2.1.', oct: 0, verb: 0.3 },
        { c: 'organ', p: 'x_______________', e: 2, vol: 0.7 },
        { m: 'bell', e: 1, oct: 1, verb: 0.5 },
        { c: 'choir', p: { 3: 'x_______________' }, verb: 0.5, vol: 0.8 },
        { m: 'strings', e: 4, oct: 1, v: 0.9 },
      ],
    },
    forge: {
      id: 'bk-forge', title: 'Anvil Heart', genre: 'Fantasy metal', bpm: 150, key: 52, scale: 'phrygian', fill: 'snare', loopFrom: 1,
      prog: { A: [0, 1, 0, 6], B: [5, 6, 0, 1] },
      form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 2], ['B', 8, 3]],
      lead: { density: 0.55, sync: 0.4, start: 4, lo: 0, hi: 10 },
      tracks: [
        { d: 'kick', p: { 2: 'X.x.X.x.X.x.X.x.', 3: 'XxXxXxXxXxXxXxXx' }, tune: 1.1, len: 0.05, vol: 0.7 },
        { d: 'snare', p: { 2: ROCK_S }, vol: 0.9 },
        { d: 'ride', p: { 2: 'x...x...x...x...' } },
        { d: 'taiko', p: { 1: 'x.......x.......' }, max: 1 },
        { c: 'power', p: { 1: 'x_______________', 2: 'x.x.xx.xx.x.xx.x' }, voicing: 'power', oct: -1, mute: 1 },
        { b: 'pluckbass', p: { 2: '0.0.00.00.0.00.0' }, cut: 1200 },
        { c: 'choir', p: 'x_______________', e: 1, verb: 0.4, vol: 0.7 },
        { m: 'guitar', e: 2, oct: 1, verb: 0.2, delay: 0.15 },
        { a: 'guitar', p: { 4: '0o2o0o2o0o2o0o2o' }, oct: 1, vol: 0.6 },
      ],
    },
    mars: {
      id: 'bk-mars', title: 'Red Horizon', genre: 'Space synthwave', bpm: 118, key: 49, scale: 'minor', fill: 'snare', loopFrom: 1, verb: 0.45,
      prog: { A: [0, 5, 2, 6], B: [3, 4, 5, 6] },
      form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
      lead: { density: 0.4, start: 4, maxLen: 8 },
      tracks: [
        { d: 'kick', p: { 2: 'X.......X.......', 3: FOUR } },
        { d: 'snare', p: { 2: ROCK_S }, vol: 0.7, len: 0.12, verb: 0.4 },
        { d: 'hat', p: { 2: 'x.x.x.x.x.x.x.x.' }, vol: 0.5 },
        { b: 'sub', p: '0.0.0.0.0.0.0.0.', duck: true },
        { a: 'pluck', p: '0121o1210121o121', oct: 1, delay: 0.35, pan: -0.3, vol: 0.8 },
        { c: 'pad', p: 'x_______________', cut: 1500, verb: 0.5, duck: true },
        { m: 'bell', e: 1, max: 2, oct: 1, delay: 0.3 },
        { m: 'supersaw', e: 3, oct: 1, v: 0.85, verb: 0.3 },
        { a: 'acid', p: { 4: '0.0o0.0o0.0o0.0o' }, oct: -1, cut: 2000 },
      ],
    },
    grid: {
      id: 'bk-grid', title: 'Pixel Brawl', genre: 'Chiptune', bpm: 144, key: 57, scale: 'major', fill: 'chipnoise', loopFrom: 1,
      prog: { A: [0, 4, 5, 3], B: [3, 4, 2, 5] },
      form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
      lead: { density: 0.65, sync: 0.4, start: 4, stacc: 0.35 },
      tracks: [
        { d: 'chipkick', p: { 1: 'x.......x.......', 2: 'x.....x.x.......' } },
        { d: 'chipnoise', p: { 2: '....x.......x...', 3: '..x.x..xx.x.x.xx' } },
        { b: 'chipbass', p: '0.o.0.o.0.o.0.o.', oct: -1 },
        { a: 'chip', p: '012o012o012o012o', duty: 'p12', oct: 1, vol: 0.6 },
        { m: 'chip', oct: 1, vib: 1, duty: 'p25', v: 1.1 },
        { m: 'chip', e: 4, oct: 2, duty: 'p12', v: 0.6 },
      ],
    },
  },
};

// ------------------------------------------------------------------ TURBO GOAL: stadium rock / big beat
const STOMP = 'X.......X.......', CLAP = '....X.......X...';
const turbo = {
  menu: {
    id: 'tg-menu', title: 'Warm-Up Lap', genre: 'Stadium synth-pop', bpm: 112, key: 52, scale: 'major', verb: 0.4,
    prog: { A: [0, 4, 5, 3], B: [3, 4, 0, 0] },
    form: [['A', 8, 1], ['A', 8, 2], ['B', 8, 2]],
    lead: { density: 0.4, start: 4 },
    tracks: [
      { d: 'stomp', p: STOMP, e: 2, vol: 0.8 },
      { d: 'clap', p: CLAP, e: 2, vol: 0.7, verb: 0.3 },
      { c: 'pad', p: 'x_______________', cut: 1800, duck: true, verb: 0.4 },
      { a: 'pluck', p: '0.1.2.1.0.1.2.1.', oct: 1, delay: 0.3 },
      { b: 'sub', p: '0_______0___0___', duck: true },
      { m: 'lead', e: 2, oct: 1, verb: 0.3 },
    ],
  },
  play: [{
    id: 'tg-anthem', title: 'Kickoff Anthem', genre: 'Stadium rock', bpm: 128, key: 52, scale: 'mixo', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 6, 3, 0], B: [3, 4, 0, 6] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 1], ['B', 8, 3]],
    lead: { density: 0.45, start: 4 },
    tracks: [
      { d: 'stomp', p: { 1: STOMP, 3: 'X...X...X...X...' } },
      { d: 'clap', p: CLAP, vol: 0.8, verb: 0.3 },
      { d: 'snare', p: { 3: '....X.......X...' }, vol: 0.6 },
      { d: 'hat', p: { 2: 'x.x.x.x.x.x.x.x.' }, vol: 0.6 },
      { c: 'power', p: { 1: 'x_______________', 2: 'x.x.x.x.x.x.x.x.' }, voicing: 'power', oct: -1, mute: 1, duck: true },
      { b: 'pluckbass', p: { 1: '0_______0_______', 2: '0.0.0.0.0.0.0.0.' }, duck: true, cut: 1400 },
      { m: 'guitar', e: 2, oct: 1, verb: 0.25 },
      { c: 'choir', p: { 3: 'x_______________' }, vol: 0.7, verb: 0.4 },
      { m: 'brass', e: 4, oct: 0, harm: true },
    ],
  }, {
    id: 'tg-overtime', title: 'Overtime Rush', genre: 'Big beat', bpm: 136, key: 50, scale: 'minor', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 0, 5, 6], B: [3, 4, 5, 6] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.55, sync: 0.6, start: 4, stacc: 0.4 },
    tracks: [
      { d: 'boom', p: { 1: 'X.......X.......', 2: 'X..x..X...X.....' } },
      { d: 'snare', p: { 2: '....X..-.-..X...' }, vol: 0.85 },
      { d: 'hat', p: { 2: 'x-x-x-x-x-x-x-x-' }, vol: 0.7 },
      { d: 'ohat', p: { 3: '..x...x...x...x.' }, vol: 0.6 },
      { b: 'acid', p: { 1: '0.......0.......', 2: '0.0o0.0.0.0o0.a.' }, oct: -1, cut: 1600 },
      { c: 'stab', p: { 2: 'x.....x.........' }, voicing: 'triad', delay: 0.3 },
      { m: 'lead', e: 3, oct: 1, verb: 0.2 },
      { c: 'pad', p: 'x_______________', e: 1, max: 1, cut: 900 },
      { a: 'supersaw', p: { 4: '0.2.o.2.0.2.o.2.' }, oct: 1, vol: 0.7 },
    ],
  }],
};

// ------------------------------------------------------------------ KART: disco funk / city pop
const kart = {
  menu: {
    id: 'kt-menu', title: 'Pit Stop Disco', genre: 'City pop', bpm: 104, key: 53, scale: 'major', swing: 0.1, verb: 0.35,
    prog: { A: [3, 2, 1, 4], B: [3, 4, 2, 5] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.45, sync: 0.5, start: 4 },
    tracks: [
      { c: 'epiano', p: 'x_____x_____x___', voicing: 'seventh', verb: 0.3 },
      { b: 'slap', p: '0.....0.o.....0a' },
      { d: 'kick', p: 'X...X...X...X...', e: 2, vol: 0.7 },
      { d: 'hat', p: '..x...x...x...x.', vol: 0.6 },
      { m: 'lead', oct: 1, cut: 2200, verb: 0.3, delay: 0.2, v: 0.8 },
    ],
  },
  play: [{
    id: 'kt-boulevard', title: 'Neon Boulevard', genre: 'Disco funk', bpm: 120, key: 50, scale: 'dorian', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 3, 0, 3], B: [5, 6, 4, 3] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.5, sync: 0.5, start: 4 },
    tracks: [
      { d: 'kick', p: { 1: FOUR } },
      { d: 'clap', p: { 2: '....x.......x...' }, vol: 0.75 },
      { d: 'ohat', p: '..x...x...x...x.', vol: 0.8 },
      { d: 'hat', p: { 3: 'x.xxx.xxx.xxx.xx' }, vol: 0.5, pan: 0.3 },
      { b: 'slap', p: { 1: '0.o.0.o.0.o.0.o.', 3: '0.o.0.o.0.o.0ao.' } },
      { c: 'strings', p: { 2: 'x_______________', 3: '......x.......x_' }, cut: 3200 },
      { a: 'clav', p: '.x..x..x.x..x..x', e: 2, oct: 1, pan: -0.3 },
      { m: 'brass', e: 2, oct: 1, harm: true, verb: 0.2 },
      { d: 'cowbell', p: { 4: 'x.x...x.x.x...x.' }, pan: 0.3 },
    ],
  }, {
    id: 'kt-sunset', title: 'Sunset Drift', genre: 'City pop funk', bpm: 112, key: 55, scale: 'major', swing: 0.06, fill: 'snare', loopFrom: 1,
    prog: { A: [3, 2, 5, 0], B: [3, 4, 2, 5] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 8, 2]],
    lead: { density: 0.55, sync: 0.55, start: 4 },
    tracks: [
      { d: 'kick', p: { 1: 'X.....x.X.......', 3: 'X.....x.X.x.....' } },
      { d: 'snare', p: { 2: '....X.......X..-' }, vol: 0.7 },
      { d: 'hat', p: 'x.x.x.x.x.x.x.x.', vol: 0.55 },
      { b: 'slap', p: '0..0..o.0..0.a..' },
      { c: 'epiano', p: { 1: 'x_______________', 2: '..x...x...x...x_' }, voicing: 'seventh', verb: 0.25 },
      { m: 'supersaw', e: 2, oct: 1, cut: 3500, verb: 0.3, delay: 0.2, v: 0.8 },
      { a: 'bell', p: { 4: '0.2.o.2.0.2.o.2.' }, oct: 1 },
    ],
  }],
};


// ------------------------------------------------------------------ GAMBIT RUSH: baroque trap
// Harpsichord and string figures over half-time 808-style drums: a chess-club
// hall that learned to hit hard.
const TRAP_K = 'X.....x...X.....', TRAP_H = 'x.x.x.x.x.x.xxx.';
const gambit = {
  menu: {
    id: 'gr-menu', title: 'Opening Theory', genre: 'Baroque chamber', bpm: 84, key: 57, scale: 'harmonic', verb: 0.5,
    prog: { A: [0, 3, 4, 0], B: [5, 3, 4, 4] },
    form: [['A', 8, 1], ['B', 8, 2], ['A', 8, 2]],
    lead: { density: 0.4, start: 4 },
    tracks: [
      { a: 'harpsi', p: '0.2.o.2.1.2.o.2.', oct: 0, verb: 0.35, pan: -0.25 },
      { c: 'strings', p: 'x_______________', cut: 1900, verb: 0.45, vol: 0.85 },
      { b: 'upright', p: '0.......2.......', e: 2, vol: 0.8 },
      { d: 'boom', p: 'X...............', e: 2, vol: 0.5 },
      { d: 'shaker', p: '..x...x...x...x.', e: 2, vol: 0.4 },
      { m: 'flute', oct: 1, verb: 0.45, delay: 0.25 },
    ],
  },
  play: [{
    id: 'gr-fork', title: 'Fork in the Road', genre: 'Baroque trap', bpm: 140, key: 50, scale: 'harmonic', fill: 'snare', loopFrom: 1,
    prog: { A: [0, 5, 3, 4], B: [0, 3, 5, 4], C: [5, 5, 4, 4] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['C', 4, 1], ['A', 8, 2], ['B', 8, 3]],
    lead: { density: 0.5, sync: 0.5, start: 4 },
    tracks: [
      { a: 'harpsi', p: { 1: '0.2.o.2.1.2.o.2.', 3: '0212o2120212o212' }, oct: 0, verb: 0.25, pan: -0.3 },
      { c: 'strings', p: 'x_______________', cut: 2400, verb: 0.35, vol: 0.8 },
      { d: 'boom', p: { 2: TRAP_K, 3: 'X.....x...X..x..' }, vol: 0.95 },
      { d: 'clap', p: { 2: '........X.......' }, vol: 0.8 },
      { d: 'hat', p: { 2: TRAP_H, 3: 'xxx.x.xxx.x.xxxx' }, vol: 0.6, pan: 0.2 },
      { b: 'sub', p: { 1: '0_______________', 2: '0_____0___0_____' }, e: 1, duck: true },
      { c: 'stab', p: '...x.....x......', e: 3, voicing: 'triad', delay: 0.3, vol: 0.7 },
      { m: 'brass', e: 3, oct: 1, harm: true, verb: 0.25 },
      { m: 'flute', e: 2, max: 2, oct: 1, verb: 0.3, delay: 0.2 },
      { d: 'snare', p: { 4: '....X.......X..x' }, vol: 0.7 },
    ],
  }, {
    id: 'gr-endgame', title: 'Endgame', genre: 'Orchestral trap', bpm: 146, key: 52, scale: 'phrygian', fill: 'taiko', loopFrom: 1,
    prog: { A: [0, 1, 0, 6], B: [5, 6, 0, 1] },
    form: [['A', 4, 1], ['A', 8, 2], ['B', 8, 3], ['A', 4, 2], ['B', 8, 3]],
    lead: { density: 0.45, sync: 0.6, start: 2 },
    tracks: [
      { c: 'choir', p: 'x_______________', e: 1, verb: 0.5, vol: 0.8 },
      { a: 'harpsi', p: '0.1.2.1.o.2.1.2.', oct: 1, verb: 0.2, pan: 0.3 },
      { d: 'boom', p: { 2: TRAP_K, 3: 'X..x..x...X.....' } },
      { d: 'taiko', p: { 1: 'x.......x.......', 3: 'x..x..x.x.......' }, vol: 0.55, verb: 0.3 },
      { d: 'clap', p: { 2: '........X.......' }, vol: 0.8 },
      { d: 'hat', p: { 2: TRAP_H }, vol: 0.55 },
      { b: 'sub', p: '0_____0___0_____', e: 1, duck: true },
      { c: 'strings', p: { 3: 'x.x.x.x.x.x.x.x.' }, cut: 2800, vol: 0.7 },
      { m: 'strings', e: 2, oct: 1, verb: 0.3 },
    ],
  }],
};

export const SOUNDTRACKS = { boxfire, shardfall, 'wobble-rush': wobble, bonkfall, 'turbo-goal': turbo, kart, gambit };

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
