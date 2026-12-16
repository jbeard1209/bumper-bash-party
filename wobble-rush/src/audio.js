// All sound is synthesized: boings, whooshes, splats and a bouncy little music loop.
let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
export const vol = { music: +(localStorage.getItem('wr_music') ?? 0.5), sfx: +(localStorage.getItem('wr_sfx') ?? 0.8) };

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = vol.music * 0.35; musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function setVolumes() {
  localStorage.setItem('wr_music', vol.music); localStorage.setItem('wr_sfx', vol.sfx);
  if (sfxBus) sfxBus.gain.value = vol.sfx; if (musicBus) musicBus.gain.value = vol.music * 0.35;
}

function tone(type, f0, f1, dur, gain = 0.3, when = 0, bus = sfxBus) {
  if (!ctx) return;
  const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, f0, f1, gain = 0.3, q = 1, when = 0, type = 'bandpass') {
  if (!ctx) return;
  const t = ctx.currentTime + when, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t); s.stop(t + dur + 0.02);
}

const last = {};
export function sfx(name, near = 1) {
  if (!ctx || near <= 0.02) return;
  const now = performance.now(); if (last[name] && now - last[name] < 40) return; last[name] = now;
  const k = near;
  switch (name) {
    case 'jump': tone('sine', 300 + Math.random() * 40, 720, 0.16, 0.18 * k); break;
    case 'land': tone('sine', 140, 60, 0.12, 0.25 * k); noise(0.08, 900, 300, 0.08 * k); break;
    case 'dive': noise(0.25, 600, 2400, 0.16 * k, 1.4); break;
    case 'flop': tone('sine', 120, 50, 0.15, 0.25 * k); break;
    case 'boing': tone('triangle', 180, 520, 0.08, 0.25 * k); tone('sine', 520, 260, 0.3, 0.18 * k, 0.07); break;
    case 'whack': noise(0.18, 2200, 500, 0.35 * k, 0.8); tone('square', 160, 70, 0.15, 0.12 * k); break;
    case 'bonk': tone('triangle', 420, 200, 0.1, 0.2 * k); break;
    case 'smash': noise(0.45, 3000, 200, 0.4 * k, 0.6); tone('sawtooth', 120, 40, 0.3, 0.12 * k); break;
    case 'thud': tone('sine', 90, 45, 0.2, 0.4 * k); noise(0.1, 400, 120, 0.2 * k); break;
    case 'splash': noise(0.5, 1800, 200, 0.35 * k, 0.7, 0, 'lowpass'); tone('sine', 300, 90, 0.35, 0.12 * k); break;
    case 'tile': tone('triangle', 880 + Math.random() * 200, 700, 0.06, 0.06 * k); break;
    case 'steal': [0, 0.06, 0.12].forEach((w, i) => tone('triangle', 660 * (1 + i * 0.26), 700 * (1 + i * 0.26), 0.12, 0.16, w)); break;
    case 'lost': tone('triangle', 500, 250, 0.35, 0.18); break;
    case 'qualify': [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.22, 0.2, i * 0.09)); break;
    case 'out': [392, 370, 349, 262].forEach((f, i) => tone('sawtooth', f, f * 0.98, 0.3, 0.09, i * 0.22)); break;
    case 'count': tone('square', 660, 660, 0.12, 0.12); break;
    case 'go': [523, 784, 1047].forEach((f) => tone('square', f, f, 0.35, 0.1)); break;
    case 'crown': [523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, 0.4, 0.2, i * 0.1)); break;
    case 'click': tone('sine', 900, 1200, 0.05, 0.1); break;
    case 'whoosh': noise(0.6, 300, 3000, 0.12, 0.8); break;
    case 'respawn': tone('sine', 400, 900, 0.25, 0.15); break;
  }
}

// ---- music: a tiny step sequencer ----
let musicOn = false, nextT = 0, step = 0, timer = null, song = 0;
const SONGS = [
  { bpm: 132, root: 60, prog: [0, 5, 3, 4], scale: [0, 2, 4, 7, 9] },
  { bpm: 140, root: 62, prog: [0, 3, 5, 4], scale: [0, 2, 4, 7, 9] },
  { bpm: 118, root: 57, prog: [0, 5, 3, 4], scale: [0, 3, 5, 7, 10] },
  { bpm: 150, root: 64, prog: [0, 4, 5, 3], scale: [0, 2, 4, 7, 9] },
];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const triad = (r) => [r, r + 4, r + 7];
let rate = 1;
export function setMusicRate(r) { rate = r; }
export function playMusic(i = 0) {
  if (!ctx) return; song = i % SONGS.length; step = 0;
  if (musicOn) return; musicOn = true; nextT = ctx.currentTime + 0.1;
  timer = setInterval(schedule, 40);
}
export function stopMusic() { musicOn = false; clearInterval(timer); rate = 1; }
function schedule() {
  if (!musicOn || !ctx) return;
  const S = SONGS[song], spb = 60 / (S.bpm * rate) / 2; // eighth notes
  while (nextT < ctx.currentTime + 0.15) {
    const bar = Math.floor(step / 8) % 4, beat = step % 8, w = nextT - ctx.currentTime;
    const deg = [0, 5, 7, 9, 2, 4, 5, 7][S.prog[bar] % 8];
    const root = S.root + deg - (deg > 7 ? 12 : 0);
    // bass
    if (beat % 2 === 0) tone('triangle', mtof(root - 24 + (beat === 4 ? 7 : 0)), mtof(root - 24 + (beat === 4 ? 7 : 0)), spb * 1.6, 0.32, w, musicBus);
    // chords on off-beats
    if (beat % 2 === 1) for (const n of triad(root)) tone('square', mtof(n), mtof(n), spb * 0.5, 0.035, w, musicBus);
    // bouncy lead
    if ((step * 7 + bar * 3) % 5 < 3) { const sc = S.scale; const n = S.root + 12 + sc[(step * 3 + bar) % sc.length]; tone('sine', mtof(n), mtof(n), spb * 0.9, 0.08, w, musicBus); }
    // drums
    if (beat % 4 === 0) { const t = nextT; const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15); o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.16); }
    if (beat % 4 === 2) { const t = nextT, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 1800; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12); s.connect(f); f.connect(g); g.connect(musicBus); s.start(t); s.stop(t + 0.13); }
    { const t = nextT, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 7000; g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04); s.connect(f); f.connect(g); g.connect(musicBus); s.start(t); s.stop(t + 0.05); }
    nextT += spb; step++;
  }
}
