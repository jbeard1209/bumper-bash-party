// Sound: Kenney sample sounds (CC0) layered with small synthesized hits. Distant sounds are quieter.
import { A } from './assets.js';
import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';
let ctx = null, master = null, noiseBuf = null;
let out = null; // where noise()/tone()/sample() send sound: master, or a stereo panner for a positioned sound
const buffers = {};
function decodeSamples() {
  for (const [k, ab] of Object.entries(A.sounds)) {
    if (buffers[k] !== undefined) continue;
    buffers[k] = null;
    try { ctx.decodeAudioData(ab.slice(0), (b) => { buffers[k] = b; }, () => {}); } catch (e) { /* unsupported format: synth fallback */ }
  }
}
function sample(name, { vol = 0.5, rate = 1, delay = 0 } = {}) {
  if (!ctx || !buffers[name]) return false;
  const s = ctx.createBufferSource(); s.buffer = buffers[name]; s.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(g); g.connect(out || master); s.start(ctx.currentTime + delay);
  return true;
}
let vol = +(localStorage.getItem('bf_vol') ?? 0.6);
// Music starts very quiet (Dec 26: the owner wants footsteps and shots to be what you hear). The key is
// new on purpose, so a phone that saved the old loud default starts quiet too. 0 turns it off.
let musicVol = +(localStorage.getItem('bf_music2') ?? 0.15);
let musicBus = null, music = null, matchNo = 0, lastMatch = null;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); decodeSamples(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = vol;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = musicVol * 0.5; musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    decodeSamples();
  } catch (e) { ctx = null; }
}
export function setVolume(v) { vol = v; localStorage.setItem('bf_vol', v); if (master) master.gain.value = v; }
export function getVolume() { return vol; }
// in a match the music sits lower so footsteps and gunfire stay easy to hear
let duck = 1;
const musicGain = () => musicVol * 0.5 * duck;
export function setMusicVolume(v) { musicVol = v; localStorage.setItem('bf_music2', v); if (musicBus) musicBus.gain.value = musicGain(); }
export function getMusicVolume() { return musicVol; }

// ---- music: original drum & bass soundtrack (shared/music.js + soundtracks.js)
// musicFor('menu') in menus; musicFor('match', game) during a match (tracks alternate per match)
export function musicFor(kind, game) {
  if (!ctx) return;
  duck = kind === 'match' ? 0.45 : 1; if (musicBus) musicBus.gain.value = musicGain();
  if (!music) music = createMusic(ctx, musicBus);
  const T = SOUNDTRACKS.boxfire;
  if (kind !== 'match') return music.play(T.menu);
  if (game !== lastMatch) { lastMatch = game; matchNo++; }
  music.play(T.play[(matchNo - 1) % T.play.length]);
}
export function setMusicRate(r) { music?.setRate(r); }
export function musicState() { return music ? { song: music.song?.id || null, rate: music.rate, boost: music.boost } : null; }

function noise(dur, { vol = 0.3, freq = 2000, q = 1, type = 'lowpass', delay = 0, sweep = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq + sweep), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(out || master);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, delay = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(out || master); o.start(t); o.stop(t + dur + 0.05);
}

// Gunshots are layered from noise so they sound like firearms rather than toy blasters:
// a sharp high crack, a low body thump, a mechanical click and a room tail that grows with distance.
// [crack vol, crack len, body freq, body vol, thump Hz, tail len]
const GUN = {
  rifle: [0.7, 0.05, 900, 0.75, 95, 0.45], smg: [0.55, 0.035, 1200, 0.55, 120, 0.32],
  pistol: [0.6, 0.04, 1000, 0.55, 110, 0.35], cannon: [0.8, 0.06, 650, 0.95, 70, 0.6],
  scatter: [0.75, 0.07, 520, 1.0, 60, 0.65], rail: [0.95, 0.06, 700, 0.9, 55, 0.9],
  burst: [0.5, 0.03, 1350, 0.45, 130, 0.28], stub: [0.8, 0.075, 480, 1.0, 58, 0.6],
};
function gunshot(w, v, dist) {
  const g = GUN[w] || GUN.rifle; const far = Math.min(1, dist / 40);
  const j = 0.94 + Math.random() * 0.12;
  noise(g[1], { vol: g[0] * v * (1 - far * 0.7), freq: 5200 * j, type: 'highpass', q: 0.5 });
  noise(0.11, { vol: g[3] * v, freq: g[2] * j, type: 'lowpass', q: 0.9, sweep: -g[2] * 0.6 });
  tone(g[4] * j, 0.12, { vol: 0.45 * v * (1 - far * 0.5), slide: -g[4] * 0.45 });
  noise(g[5], { vol: 0.16 * v * (0.6 + far), freq: 380, type: 'lowpass', q: 0.6, delay: 0.02 });
  if (dist < 2) noise(0.02, { vol: 0.12, freq: 3400, type: 'bandpass', q: 3, delay: 0.035 });
  if (w === 'rail') noise(0.3, { vol: 0.18 * v, freq: 2600, type: 'bandpass', q: 1.5, sweep: -2000, delay: 0.01 });
}

// play `fn` panned left/right (-1..1) so you can hear where enemies are
function at(pan, fn) {
  if (!ctx) return;
  if (!pan || !ctx.createStereoPanner) return fn();
  const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)) * 0.85; p.connect(master);
  out = p; try { fn(); } finally { out = null; }
}
// a boot step: low thud + gritty scuff
function boot(v, crouch) {
  noise(0.06, { vol: 0.5 * v, freq: 320 + Math.random() * 80, type: 'lowpass', q: 0.7 });
  noise(0.09, { vol: (crouch ? 0.12 : 0.22) * v, freq: 2400 + Math.random() * 900, type: 'bandpass', q: 1.2, delay: 0.012 });
}

export const sfx = {
  shot(w, dist = 0, pan = 0) { at(pan, () => gunshot(w, 1 / (1 + dist * 0.05), dist)); },
  // footsteps: yours quietly, everyone else's by distance and direction (out to ~28 m)
  // loud: 1 walking, ~1.4 sprinting (carries further), ~0.35 crouched (only heard up close)
  footstep(dist = 0, pan = 0, crouch = false, loud = 1) {
    const v = dist <= 0 ? 0.55 : Math.max(0, 1 - dist / (28 * loud)) ** 1.6 * 0.9 * Math.min(1.15, 0.6 + loud * 0.4);
    if (v < 0.02) return;
    at(pan, () => boot(v, crouch));
  },
  impact(dist = 0, pan = 0) { const v = Math.max(0, 1 - dist / 18); if (v > 0.05) at(pan, () => { noise(0.05, { vol: 0.35 * v, freq: 3800, type: 'bandpass', q: 2 }); noise(0.08, { vol: 0.2 * v, freq: 700 }); }); },
  whiz(pan = 0) { at(pan, () => noise(0.14, { vol: 0.16, freq: 3000, type: 'bandpass', q: 3, sweep: -1800 })); },
  boom(dist = 0) { const v = 1 / (1 + dist * 0.04); noise(0.9, { vol: 0.9 * v, freq: 900, sweep: -800 }); tone(55, 0.6, { vol: 0.6 * v, slide: -25 }); sample('enemy_destroy', { vol: 0.5 * v, rate: 0.6 }); },
  step(k = 1) { boot(0.45 * k, false); },
  swap() { if (!sample('weapon_change', { vol: 0.4 })) tone(600, 0.05, { type: 'square', vol: 0.05 }); },
  dash() { noise(0.3, { vol: 0.25, freq: 2500, type: 'bandpass', q: 0.7, sweep: -1800 }); tone(300, 0.2, { vol: 0.08, slide: 500 }); },
  throwNade() { noise(0.12, { vol: 0.15, freq: 1500, type: 'bandpass' }); tone(900, 0.05, { type: 'square', vol: 0.04, delay: 0.05 }); },
  streak() { [523, 784, 1047, 1568].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.14, delay: i * 0.06 })); },
  hit(head) { tone(head ? 1500 : 1000, 0.06, { type: 'square', vol: 0.07 }); if (head) tone(2200, 0.08, { type: 'sine', vol: 0.08, delay: 0.03 }); },
  hurt() { if (!sample('enemy_hurt', { vol: 0.35, rate: 0.8 })) { noise(0.15, { vol: 0.25, freq: 600 }); tone(180, 0.15, { type: 'sawtooth', vol: 0.06, slide: -80 }); } },
  kill() { tone(660, 0.1, { type: 'triangle', vol: 0.18 }); tone(990, 0.16, { type: 'triangle', vol: 0.18, delay: 0.07 }); },
  bounty() { [660, 880, 1320].forEach((f, i) => tone(f, 0.15, { type: 'triangle', vol: 0.18, delay: i * 0.07 })); },
  shatter(dist = 0) { sample('enemy_destroy', { vol: 0.35 / (1 + dist * 0.05), rate: 1.1 }); },
  death() { tone(300, 0.5, { type: 'sawtooth', vol: 0.12, slide: -240 }); noise(0.4, { vol: 0.2, freq: 900 }); },
  jump() { if (!sample(['jump_a', 'jump_b', 'jump_c'][(Math.random() * 3) | 0], { vol: 0.25 })) tone(260, 0.08, { vol: 0.05, slide: 120 }); },
  land(k) { if (!sample('land', { vol: 0.3 * k + 0.1 })) noise(0.08, { vol: 0.12 * k, freq: 500 }); },
  slide() { noise(0.35, { vol: 0.1, freq: 1200, type: 'bandpass', q: 0.6, sweep: -700 }); },
  pad() { tone(200, 0.3, { type: 'sine', vol: 0.2, slide: 700 }); noise(0.2, { vol: 0.1, freq: 3000 }); },
  // mechanical reload: mag release click, mag out, mag in clack, charging handle rack
  reload(time = 1.6) {
    const c = (t, f, v, d = 0.03) => { noise(d, { vol: v, freq: f, type: 'bandpass', q: 4, delay: t }); noise(d * 0.6, { vol: v * 0.5, freq: 600, delay: t }); };
    c(0.1 * time, 3200, 0.25); c(0.22 * time, 1500, 0.3, 0.06);
    c(0.66 * time, 1800, 0.45, 0.05); c(0.7 * time, 900, 0.3, 0.04);
    c(0.84 * time, 2600, 0.3); c(0.9 * time, 1700, 0.35, 0.05);
  },
  pickup(type) { if (type === 'health') { tone(520, 0.1, { vol: 0.15 }); tone(780, 0.15, { vol: 0.15, delay: 0.08 }); } else { [440, 660, 880, 1100].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.07, delay: i * 0.05 })); } },
  empty() { tone(1200, 0.02, { type: 'square', vol: 0.04 }); },
  countdown(last) { tone(last ? 880 : 440, last ? 0.35 : 0.15, { type: 'triangle', vol: 0.2 }); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.18, delay: i * 0.12 })); },
  rung() { [500, 750].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.08, delay: i * 0.06 })); },
  ui() { tone(700, 0.04, { type: 'triangle', vol: 0.08 }); },
};
