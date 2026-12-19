import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';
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
    case 'rattle': for (let i = 0; i < 4; i++) tone('square', 210 + i * 12, 190, 0.035, 0.05 * k, i * 0.07); noise(0.3, 1400, 700, 0.06 * k, 1); break;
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

// ---- Beat Bounce: the round is its own drum machine ----
// One call per beat, worked out from the round clock, so the beat and the floor always agree on
// every device. Drums and bass follow the music volume; the 1-2-3 warning pings and the drop are
// sound effects, so they're still there with the music turned off.
const BASS = [55, 55, 65.41, 49, 55, 55, 73.42, 61.74];
function hit(dur, f0, f1, gain, type, bus, when = 0, q = 1) {
  const t = ctx.currentTime + when, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + dur + 0.02);
}
export function beatHit(n, kind, bpm = 120) {
  if (!ctx) return;
  const beat = 60 / bpm, k = ((n % 4) + 4) % 4, m = musicBus, root = BASS[Math.floor(n / 4) % BASS.length];
  tone('sine', 160, 42, 0.3, 1.3, 0, m); // kick
  if (k & 1) hit(0.16, 1800, 900, 0.9, 'bandpass', m, 0, 0.9); // clap on 2 and 4
  hit(0.05, 9000, 7000, 0.35, 'highpass', m, beat / 2); // off-beat hat
  tone('sawtooth', root * 2, root * 2, beat * 0.42, 0.32, 0, m); tone('sawtooth', root * 2, root * 2, beat * 0.3, 0.22, beat / 2, m); // bass
  if (kind === 'warn') tone('triangle', [660, 784, 988][k] || 660, ([660, 784, 988][k] || 660) * 1.01, 0.12, 0.2);
  else if (kind === 'drop') { noise(0.7, 5000, 400, 0.3, 0.6); tone('sawtooth', 300, 60, 0.4, 0.14); }
}

// ---- music: original party soundtrack (shared/music.js + soundtracks.js) ----
let music = null;
export function setMusicRate(r) { music?.setRate(r); }
// playMusic('menu') or playMusic(roundType, roundNo): races alternate two bouncy tracks,
// survival/tag rounds get the march, the final gets the fanfare.
export function playMusic(type = 'menu', n = 0) {
  if (!ctx) return;
  if (!music) music = createMusic(ctx, musicBus);
  const T = SOUNDTRACKS['wobble-rush'], [gallop, hop, tumble, summit] = T.play;
  music.play(type === 'menu' ? T.menu : type === 'final' ? summit : type === 'survival' || type === 'tag' ? tumble : n % 2 ? hop : gallop);
}
export function stopMusic() { music?.stop(); }
export function musicState() { return music ? { song: music.song?.id || null, rate: music.rate, boost: music.boost } : null; }
