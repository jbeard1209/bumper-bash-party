// Crown Snatch sound: every effect is synthesized (clacks, zaps, chimes, booms),
// and the soundtrack comes from the shared procedural music engine.
import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';

let ctx = null, master = null, sfxGain = null, musicGain = null, music = null, noiseBuf = null;
export const audioSettings = { sfx: +(localStorage.getItem('cs_sfx') ?? 0.8), music: +(localStorage.getItem('cs_music') ?? 0.4) };
export function saveAudio() { localStorage.setItem('cs_sfx', audioSettings.sfx); localStorage.setItem('cs_music', audioSettings.music); applyVolumes(); }
function applyVolumes() { if (!ctx) return; sfxGain.gain.value = audioSettings.sfx; musicGain.gain.value = audioSettings.music * 0.55; }

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.connect(master);
  sfxGain = ctx.createGain(); sfxGain.connect(comp);
  musicGain = ctx.createGain(); musicGain.connect(comp);
  applyVolumes();
  music = createMusic(ctx, musicGain);
  if (pendingSong) { music.play(pendingSong); pendingSong = null; }
}
let pendingSong = null;
export function playMusic(which) {
  const T = SOUNDTRACKS.crown;
  const song = which === 'menu' ? T.menu : T.play[(which | 0) % T.play.length];
  if (!music) { pendingSong = song; return; }
  music.play(song);
}
export function musicRate(r) { if (music) music.setRate(r); }
export function musicState() { return { on: !!music, ctx: ctx && ctx.state }; }

function tone(freq, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(sfxGain); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 1200, q = 1, delay = 0, type = 'bandpass') {
  if (!ctx) return;
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxGain); s.start(t, Math.random() * 0.5); s.stop(t + dur);
}
// a wooden chess-piece "clack" (two short resonant knocks)
function clack(pitch = 1, vol = 0.3) {
  tone(820 * pitch, 0.05, 'triangle', vol * 0.6, 0.8); tone(1650 * pitch, 0.03, 'sine', vol * 0.3, 0.9);
  noise(0.03, vol * 0.5, 2400 * pitch, 3);
}
const last = {};
function limit(name, ms) { const n = performance.now(); if (last[name] && n - last[name] < ms) return false; last[name] = n; return true; }

export function sfx(name, o = {}) {
  if (!ctx) return;
  switch (name) {
    case 'click': tone(660, 0.06, 'triangle', 0.12); break;
    case 'select': tone(520, 0.05, 'triangle', 0.08); tone(780, 0.07, 'triangle', 0.08, 0, 0.03); break;
    case 'deny': if (limit('deny', 120)) tone(200, 0.13, 'square', 0.05, 0.7); break;
    case 'step': if (limit('step', 45)) { tone(300 + Math.random() * 40, 0.05, 'sine', 0.07, 1.6); } break;
    case 'drop': clack(0.8, 0.35); tone(240, 0.18, 'sine', 0.14, 2.2); noise(0.12, 0.1, 1200, 0.8); break;
    case 'tick': tone(o.hi ? 1320 : 990, 0.035, 'sine', o.v ?? 0.05); break;
    case 'strike': if (limit('strike', 30)) { noise(0.07, 0.22, 2200, 1.2); tone(140 + Math.random() * 40, 0.08, 'square', 0.05, 0.5); } break;
    case 'zap': if (limit('zap', 30)) { tone(1100 + Math.random() * 400, 0.14, 'sawtooth', 0.045, 0.3); noise(0.1, 0.08, 4200, 2); } break;
    case 'leap': if (limit('leap', 40)) tone(500, 0.16, 'sine', 0.07, 2); break;
    case 'kick': clack(0.6, 0.4); noise(0.2, 0.25, 900, 0.7); tone(160, 0.15, 'triangle', 0.12, 0.5); break;
    case 'crack': clack(1.3, 0.3); break;
    case 'break': noise(0.25, 0.22, 1400, 0.8); clack(0.8, 0.25); break;
    case 'hit': noise(0.3, 0.3, 700, 0.6, 0, 'lowpass'); tone(320, 0.3, 'square', 0.07, 0.4); break;
    case 'steal': [0, 7, 12, 16].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.35, 'triangle', 0.13, 0, i * 0.06)); noise(0.4, 0.2, 3000, 0.8); break;
    case 'lost': [12, 7, 3, 0].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.3, 'triangle', 0.1, 0, i * 0.07)); break;
    case 'pickup': [0, 4, 7, 12].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.4, 'triangle', 0.12, 0, i * 0.07)); break;
    case 'blink': tone(400, 0.2, 'sine', 0.1, 4); noise(0.15, 0.1, 5000, 1.5); break;
    case 'frost': for (let i = 0; i < 6; i++) tone(1800 + i * 260, 0.5, 'sine', 0.045, 1.02, i * 0.04); noise(0.5, 0.1, 6000, 1); break;
    case 'boom': noise(0.9, 0.5, 260, 0.5, 0, 'lowpass'); tone(70, 0.7, 'sine', 0.45, 0.5); noise(0.4, 0.25, 1800, 0.6); break;
    case 'fuse': if (limit('fuse', 80)) noise(0.12, 0.06, 6000, 2); break;
    case 'win': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.6, 'triangle', 0.12, 0, i * 0.07)); break;
    case 'lose': [7, 4, 0, -5].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.5, 'triangle', 0.12, 0, i * 0.14)); break;
    case 'count': tone(o.go ? 880 : 440, o.go ? 0.4 : 0.15, 'triangle', 0.16); break;
    case 'warn': tone(880, 0.1, 'square', 0.05); tone(660, 0.14, 'square', 0.05, 0, 0.1); break;
  }
}
