// Synthesized sound effects and music (Web Audio). No audio files needed.
let ctx = null, master = null, sfxBus = null, musicBus = null, verb = null;
let muted = false, musicOn = true;
let musicTimer = null, step = 0, nextT = 0, song = null;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.7;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.22; musicBus.connect(master);
    // small reverb from a noise impulse
    verb = ctx.createConvolver();
    const len = ctx.sampleRate * 1.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    verb.buffer = ir;
    const vg = ctx.createGain(); vg.gain.value = 0.25; verb.connect(vg); vg.connect(master);
  } catch (e) { ctx = null; }
}
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.7; }
export function isMuted() { return muted; }
export function setMusic(on) { musicOn = on; if (musicBus) musicBus.gain.value = on ? 0.22 : 0; }

let noiseBuf = null;
function noise() {
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; return s;
}
function env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
function osc(type, f0, f1, dur, vol, { delay = 0, dest = sfxBus, rev = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  env(g, t, 0.004, vol, dur);
  o.connect(g); g.connect(dest); if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r); r.connect(verb); }
  o.start(t); o.stop(t + dur + 0.05);
}
function nz(dur, vol, { f = 2000, q = 0.8, type = 'bandpass', f1 = null, delay = 0, dest = sfxBus, rev = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = noise(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  fl.type = type; fl.frequency.setValueAtTime(f, t); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur); fl.Q.value = q;
  env(g, t, 0.003, vol, dur);
  s.connect(fl); fl.connect(g); g.connect(dest); if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r); r.connect(verb); }
  s.start(t); s.stop(t + dur + 0.05);
}

export const sfx = {
  hit(power = 10) {
    const p = Math.min(1, power / 100);
    nz(0.08 + p * 0.2, 0.5 + p * 0.4, { f: 1800 - p * 900, q: 0.7, type: 'lowpass', rev: p * 0.6 });
    osc('sine', 160 - p * 60, 45, 0.12 + p * 0.25, 0.6 + p * 0.4);
    if (p > 0.6) { osc('square', 90, 30, 0.4, 0.25, { rev: 0.5 }); nz(0.5, 0.25, { f: 400, type: 'lowpass', rev: 0.8 }); }
  },
  swing(heavy) { nz(heavy ? 0.22 : 0.13, heavy ? 0.25 : 0.15, { f: heavy ? 600 : 1200, f1: heavy ? 2400 : 3500, q: 1.5 }); },
  jump() { osc('triangle', 260, 520, 0.1, 0.12); nz(0.06, 0.06, { f: 3000 }); },
  djump() { osc('triangle', 400, 900, 0.14, 0.13); },
  land() { nz(0.08, 0.18, { f: 300, type: 'lowpass' }); },
  shield() { osc('sine', 1400, 1100, 0.12, 0.18); osc('triangle', 700, 650, 0.15, 0.12); },
  parry() { osc('sine', 1320, 1320, 0.4, 0.3, { rev: 0.8 }); osc('sine', 1980, 1980, 0.5, 0.2, { delay: 0.04, rev: 0.8 }); nz(0.1, 0.2, { f: 6000 }); },
  break() { nz(0.6, 0.6, { f: 3000, f1: 300, rev: 0.6 }); osc('sawtooth', 600, 80, 0.6, 0.25); },
  ko() {
    osc('sine', 90, 30, 1.0, 0.9, { rev: 0.4 }); nz(1.2, 0.7, { f: 2000, f1: 120, type: 'lowpass', rev: 1 });
    osc('sawtooth', 1600, 200, 0.7, 0.12, { delay: 0.05, rev: 0.6 });
    nz(1.6, 0.18, { f: 900, q: 0.4, delay: 0.25, rev: 1 }); // crowd-ish roar
  },
  dodge() { nz(0.12, 0.12, { f: 2500, f1: 800, q: 1 }); },
  grab() { nz(0.06, 0.2, { f: 900 }); osc('square', 220, 180, 0.06, 0.08); },
  throw() { nz(0.25, 0.25, { f: 500, f1: 2500, q: 1.2 }); },
  proj(kind) {
    if (kind === 'orb' || kind === 'wisp' || kind === 'soul' || kind === 'beam') { osc('sine', 900, 1500, 0.18, 0.15, { rev: 0.4 }); osc('triangle', 450, 700, 0.2, 0.1); }
    else if (kind === 'laser') osc('square', 1800, 300, 0.15, 0.1);
    else if (kind === 'bolt' || kind === 'knife') nz(0.1, 0.2, { f: 4000, f1: 1500, q: 2 });
    else nz(0.18, 0.18, { f: 700, f1: 2000, q: 1.4 });
  },
  explode() { osc('sine', 120, 30, 0.7, 0.9); nz(0.9, 0.7, { f: 1500, f1: 100, type: 'lowpass', rev: 0.8 }); },
  pick() { osc('square', 660, 660, 0.06, 0.1); osc('square', 990, 990, 0.1, 0.1, { delay: 0.06 }); },
  powerup() { [523, 659, 784, 1047].forEach((f, i) => osc('triangle', f, f, 0.12, 0.13, { delay: i * 0.05 })); },
  ledge() { osc('triangle', 300, 200, 0.06, 0.12); },
  tech() { osc('sine', 1000, 1600, 0.08, 0.15); },
  counter() { osc('sawtooth', 300, 1200, 0.15, 0.2); nz(0.2, 0.3, { f: 5000 }); },
  count() { osc('square', 660, 660, 0.15, 0.15); },
  go() { osc('square', 990, 990, 0.35, 0.18); osc('square', 1320, 1320, 0.35, 0.12); nz(0.8, 0.2, { f: 1200, q: 0.3, rev: 1 }); },
  game() { [784, 659, 523, 392].forEach((f, i) => osc('square', f, f, 0.2, 0.12, { delay: i * 0.12 })); nz(2, 0.2, { f: 1000, q: 0.3, delay: 0.4, rev: 1 }); },
  ui() { osc('triangle', 880, 1100, 0.05, 0.08); },
  uiBack() { osc('triangle', 600, 400, 0.06, 0.08); },
  warn() { osc('square', 440, 440, 0.12, 0.1); osc('square', 440, 440, 0.12, 0.1, { delay: 0.2 }); },
  wind() { nz(2.5, 0.25, { f: 400, f1: 1400, q: 0.6 }); },
  charge() { osc('sawtooth', 200, 700, 0.6, 0.06); },
};

// ---------- music ----------
const SONGS = {
  castle: { bpm: 132, root: 50, prog: [0, 5, 3, 4], scale: [0, 2, 4, 5, 7, 9, 11], lead: 'square' },
  isles: { bpm: 120, root: 53, prog: [0, 3, 4, 3], scale: [0, 2, 4, 5, 7, 9, 11], lead: 'triangle' },
  graves: { bpm: 116, root: 45, prog: [0, 5, 3, 4], scale: [0, 2, 3, 5, 7, 8, 10], lead: 'sawtooth' },
  forge: { bpm: 142, root: 40, prog: [0, 0, 5, 6], scale: [0, 1, 3, 5, 7, 8, 10], lead: 'sawtooth' },
  mars: { bpm: 124, root: 47, prog: [0, 5, 2, 6], scale: [0, 2, 3, 5, 7, 8, 10], lead: 'square' },
  grid: { bpm: 128, root: 48, prog: [0, 4, 5, 3], scale: [0, 2, 4, 5, 7, 9, 11], lead: 'square' },
  menu: { bpm: 104, root: 50, prog: [0, 4, 5, 3], scale: [0, 2, 4, 5, 7, 9, 11], lead: 'triangle', calm: true },
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
let rate = 1;
export function setMusicRate(r) { rate = r; }

export function startMusic(name) {
  if (!ctx) return;
  stopMusic();
  song = SONGS[name] || SONGS.castle;
  step = 0; nextT = ctx.currentTime + 0.1;
  musicTimer = setInterval(tick, 40);
}
export function stopMusic() { if (musicTimer) clearInterval(musicTimer); musicTimer = null; rate = 1; }

function note(type, f, t, dur, vol, cutoff = 3000) {
  const o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
  o.type = type; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = cutoff;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl); fl.connect(g); g.connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
}
function drum(kind, t) {
  if (kind === 'k') { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.25); }
  else { const s = noise(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = kind === 'h' ? 'highpass' : 'bandpass'; f.frequency.value = kind === 'h' ? 7000 : 1800; const d = kind === 'h' ? 0.04 : 0.15; g.gain.setValueAtTime(kind === 'h' ? 0.15 : 0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + d); s.connect(f); f.connect(g); g.connect(musicBus); s.start(t); s.stop(t + d + 0.02); }
}
function tick() {
  if (!ctx || !song) return;
  const spb = 60 / (song.bpm * rate) / 4; // 16th notes
  while (nextT < ctx.currentTime + 0.15) {
    const bar = Math.floor(step / 16) % song.prog.length, s = step % 16;
    const deg = song.prog[bar];
    const chord = [0, 2, 4].map((k) => song.root + song.scale[(deg + k) % 7] + 12 * Math.floor((deg + k) / 7));
    if (!song.calm) {
      if (s % 4 === 0) drum('k', nextT);
      if (s === 4 || s === 12) drum('s', nextT);
      if (s % 2 === 0) drum('h', nextT);
    } else if (s === 0) drum('k', nextT);
    if (s % 2 === 0) note('triangle', mtof(chord[0] - 12), nextT, spb * 1.8, 0.28, 900);
    if (s % 4 === 2) for (const n of chord) note('sawtooth', mtof(n), nextT, spb * 2, 0.025, 1800);
    const arp = [0, 1, 2, 1, 2, 0, 1, 2];
    if (s % 2 === 0 && (step >> 6) % 2 === 1) note(song.lead, mtof(chord[arp[(s / 2) % 8]] + 12), nextT, spb * 1.5, 0.045, 3500);
    if (s % 8 === 0 && (step >> 6) % 2 === 0) note(song.lead, mtof(chord[(s / 8 + bar) % 3] + 24), nextT, spb * 6, 0.04, 2500);
    step++; nextT += spb;
  }
}
