// Gambit Rush sound: every effect is synthesized (wooden clacks, chimes, booms),
// and the soundtrack comes from the shared procedural music engine.
import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';

let ctx = null, master = null, sfxGain = null, musicGain = null, music = null, noiseBuf = null;
export const audioSettings = { sfx: +(localStorage.getItem('gr_sfx') ?? 0.8), music: +(localStorage.getItem('gr_music') ?? 0.4) };
export function saveAudio() { localStorage.setItem('gr_sfx', audioSettings.sfx); localStorage.setItem('gr_music', audioSettings.music); applyVolumes(); }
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
  const T = SOUNDTRACKS.gambit;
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
    case 'select': tone(520, 0.05, 'triangle', 0.1); tone(780, 0.08, 'triangle', 0.1, 0, 0.04); break;
    case 'deny': tone(200, 0.15, 'square', 0.06, 0.7); break;
    case 'play': noise(0.25, 0.18, 900, 0.7, 0, 'lowpass'); tone(300, 0.3, 'sine', 0.15, 2.2); break;
    case 'land': if (limit('land', 40)) clack(0.9 + Math.random() * 0.2, 0.32); break;
    case 'step': if (limit('step', 30)) clack(1.1 + Math.random() * 0.25, 0.16); break;
    case 'hop': if (limit('hop', 40)) { tone(400, 0.12, 'sine', 0.08, 1.8); } break;
    case 'strike': if (limit('strike', 35)) { noise(0.08, 0.3, 1800, 1); tone(180 + Math.random() * 60, 0.09, 'square', 0.06, 0.5); } break;
    case 'zap': if (limit('zap', 35)) { tone(1300 + Math.random() * 300, 0.12, 'sawtooth', 0.05, 0.35); } break;
    case 'arrow': if (limit('arrow', 50)) { noise(0.12, 0.12, 3200, 2); tone(900, 0.08, 'sine', 0.05, 0.6); } break;
    case 'die': if (limit('die', 40)) { noise(0.25, 0.3, 1500, 0.8); clack(0.7, 0.3); tone(500, 0.2, 'triangle', 0.08, 0.5); } break;
    case 'tower': noise(1.2, 0.5, 300, 0.5, 0, 'lowpass'); tone(90, 0.9, 'sine', 0.4, 0.5); noise(0.6, 0.25, 2000, 0.8, 0.05); break;
    case 'crown': [0, 4, 7, 12].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.5, 'triangle', 0.14, 0, i * 0.09)); break;
    case 'lose': [7, 4, 0, -5].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.5, 'triangle', 0.13, 0, i * 0.14)); break;
    case 'win': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.6, 'triangle', 0.13, 0, i * 0.07)); break;
    case 'comet': noise(0.9, 0.15, 600, 0.5, 0, 'lowpass'); tone(1200, 0.9, 'sine', 0.05, 0.2); break;
    case 'boom': noise(0.9, 0.55, 260, 0.5, 0, 'lowpass'); tone(70, 0.7, 'sine', 0.5, 0.5); noise(0.4, 0.3, 1800, 0.6); break;
    case 'thud': noise(0.35, 0.35, 350, 0.6, 0, 'lowpass'); tone(110, 0.3, 'sine', 0.25, 0.6); break;
    case 'freeze': for (let i = 0; i < 6; i++) tone(1800 + i * 260, 0.5, 'sine', 0.05, 1.02, i * 0.04); noise(0.5, 0.1, 6000, 1); break;
    case 'rally': [0, 4, 7, 11, 14].forEach((s, i) => tone(660 * Math.pow(2, s / 12), 0.4, 'sine', 0.08, 0, i * 0.05)); break;
    case 'promote': [0, 7, 12, 16, 19, 24].forEach((s, i) => tone(440 * Math.pow(2, s / 12), 0.5, 'triangle', 0.1, 0, i * 0.06)); break;
    case 'check': tone(880, 0.12, 'square', 0.07); tone(660, 0.18, 'square', 0.07, 0, 0.12); break;
    case 'tick': tone(1200, 0.04, 'sine', 0.08); break;
    case 'full': tone(1046, 0.1, 'triangle', 0.06); break;
    case 'count': tone(o.go ? 880 : 440, o.go ? 0.4 : 0.15, 'triangle', 0.16); break;
  }
}
