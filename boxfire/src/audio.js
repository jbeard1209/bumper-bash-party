// Sound: Kenney sample sounds (CC0) layered with small synthesized hits. Distant sounds are quieter.
import { A } from './assets.js';
import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';
let ctx = null, master = null, noiseBuf = null;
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
  s.connect(g); g.connect(master); s.start(ctx.currentTime + delay);
  return true;
}
let vol = +(localStorage.getItem('bf_vol') ?? 0.6);
let musicVol = +(localStorage.getItem('bf_music') ?? 0.5);
let musicBus = null, music = null, matchNo = 0, lastMatch = null;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); decodeSamples(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = vol;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = musicVol * 0.5; musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    decodeSamples();
  } catch (e) { ctx = null; }
}
export function setVolume(v) { vol = v; localStorage.setItem('bf_vol', v); if (master) master.gain.value = v; }
export function getVolume() { return vol; }
export function setMusicVolume(v) { musicVol = v; localStorage.setItem('bf_music', v); if (musicBus) musicBus.gain.value = v * 0.5; }
export function getMusicVolume() { return musicVol; }

// ---- music: original drum & bass soundtrack (shared/music.js + soundtracks.js)
// musicFor('menu') in menus; musicFor('match', game) during a match (tracks alternate per match)
export function musicFor(kind, game) {
  if (!ctx) return;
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
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
function tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, delay = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

const SAMPLE_SHOT = {
  rifle: ['blaster_repeater', 1.0, 0.45], smg: ['blaster_repeater', 1.25, 0.35], pistol: ['blaster', 1.15, 0.45],
  cannon: ['blaster', 0.8, 0.6], scatter: ['blaster', 0.62, 0.7], rail: ['blaster', 0.5, 0.5],
};
const SHOT = {
  rifle: (v) => { noise(0.12, { vol: 0.5 * v, freq: 3200, sweep: -2600 }); tone(140, 0.08, { type: 'square', vol: 0.12 * v, slide: -80 }); },
  smg: (v) => { noise(0.07, { vol: 0.35 * v, freq: 4200, sweep: -3000 }); tone(220, 0.05, { type: 'square', vol: 0.07 * v, slide: -120 }); },
  scatter: (v) => { noise(0.3, { vol: 0.8 * v, freq: 1800, sweep: -1600 }); tone(70, 0.2, { type: 'sine', vol: 0.4 * v, slide: -30 }); },
  rail: (v) => { tone(1600, 0.35, { type: 'sawtooth', vol: 0.12 * v, slide: -1400 }); noise(0.25, { vol: 0.5 * v, freq: 5000, type: 'bandpass', q: 0.8, sweep: -4000 }); tone(60, 0.25, { vol: 0.35 * v }); },
  cannon: (v) => { noise(0.18, { vol: 0.7 * v, freq: 2400, sweep: -2000 }); tone(90, 0.15, { type: 'triangle', vol: 0.3 * v, slide: -40 }); },
};

export const sfx = {
  shot(w, dist = 0) {
    const v = 1 / (1 + dist * 0.06);
    const sm = SAMPLE_SHOT[w];
    if (sm && sample(sm[0], { vol: sm[2] * v, rate: sm[1] * (0.96 + Math.random() * 0.08) })) {
      // a quieter synthetic crack on top gives each gun its own punch
      (SHOT[w] || SHOT.rifle)(v * 0.45);
    } else (SHOT[w] || SHOT.cannon)(v);
  },
  boom(dist = 0) { const v = 1 / (1 + dist * 0.04); noise(0.9, { vol: 0.9 * v, freq: 900, sweep: -800 }); tone(55, 0.6, { vol: 0.6 * v, slide: -25 }); sample('enemy_destroy', { vol: 0.5 * v, rate: 0.6 }); },
  step(k = 1) { if (!sample('walking', { vol: 0.12 * k, rate: 0.9 + Math.random() * 0.25 })) noise(0.05, { vol: 0.05 * k, freq: 700 }); },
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
  reload() { tone(800, 0.03, { type: 'square', vol: 0.05 }); tone(500, 0.03, { type: 'square', vol: 0.05, delay: 0.25 }); tone(1100, 0.04, { type: 'square', vol: 0.06, delay: 0.55 }); },
  pickup(type) { if (type === 'health') { tone(520, 0.1, { vol: 0.15 }); tone(780, 0.15, { vol: 0.15, delay: 0.08 }); } else { [440, 660, 880, 1100].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.07, delay: i * 0.05 })); } },
  empty() { tone(1200, 0.02, { type: 'square', vol: 0.04 }); },
  countdown(last) { tone(last ? 880 : 440, last ? 0.35 : 0.15, { type: 'triangle', vol: 0.2 }); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.18, delay: i * 0.12 })); },
  rung() { [500, 750].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.08, delay: i * 0.06 })); },
  ui() { tone(700, 0.04, { type: 'triangle', vol: 0.08 }); },
};
