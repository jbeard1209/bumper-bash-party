// Pop Off sound: every effect is synthesized (squeaky balloon, pops, dings, buzzes),
// and the soundtrack comes from the shared procedural music engine.
import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';

let ctx = null, sfxGain = null, musicGain = null, music = null, noiseBuf = null, pendingSong = null;
const num = (k, d) => { const v = parseFloat(localStorage.getItem(k)); return Number.isFinite(v) ? v : d; };
export const audioSettings = { sfx: num('po_sfx', 0.8), music: num('po_music', 0.4) };
export function saveAudio() { try { localStorage.setItem('po_sfx', audioSettings.sfx); localStorage.setItem('po_music', audioSettings.music); } catch (e) { /* private mode */ } applyVolumes(); }
function applyVolumes() { if (!ctx) return; sfxGain.gain.value = audioSettings.sfx; musicGain.gain.value = audioSettings.music * 0.55; }

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
  sfxGain = ctx.createGain(); sfxGain.connect(comp);
  musicGain = ctx.createGain(); musicGain.connect(comp);
  applyVolumes();
  music = createMusic(ctx, musicGain);
  if (pendingSong) { music.play(pendingSong); pendingSong = null; }
}
export function playMusic(which) {
  const T = SOUNDTRACKS.popoff;
  const song = which === 'menu' ? T.menu : T.play[(which | 0) % T.play.length];
  if (!music) { pendingSong = song; return; }
  music.play(song);
}
export function musicRate(r) { if (music) music.setRate(r); }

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
const last = {};
function limit(name, ms) { const n = performance.now(); if (last[name] && n - last[name] < ms) return false; last[name] = n; return true; }
const st = (base, semis) => base * Math.pow(2, semis / 12);

export function sfx(name, o = {}) {
  if (!ctx) return;
  switch (name) {
    case 'click': tone(660, 0.06, 'triangle', 0.12); break;
    case 'key': if (limit('key', 35)) tone(1500 + Math.random() * 300, 0.02, 'sine', 0.035); break;
    case 'deny': if (limit('deny', 150)) { tone(180, 0.16, 'square', 0.06, 0.8); tone(150, 0.16, 'square', 0.05, 0.8, 0.05); } break;
    case 'ok': [0, 7].forEach((s, i) => tone(st(784, s + (o.up || 0)), 0.18, 'triangle', 0.13, 0, i * 0.05)); break;
    case 'rare': [0, 4, 7, 12].forEach((s, i) => tone(st(784, s), 0.3, 'triangle', 0.12, 0, i * 0.05)); tone(st(784, 24), 0.4, 'sine', 0.05, 0, 0.2); break;
    case 'pass': tone(500, 0.18, 'sine', 0.06, 1.8); noise(0.12, 0.05, 3000, 1.2); break;
    case 'tick': tone(o.hi ? 1320 : 990, 0.04, 'sine', o.v ?? 0.06); break;
    case 'squeak': if (limit('squeak', 90)) tone(900 + Math.random() * 500, 0.09, 'sawtooth', 0.025, 1.3); break;
    case 'pop': noise(0.35, 0.6, 1800, 0.5); noise(0.12, 0.4, 5000, 0.8); tone(120, 0.25, 'sine', 0.3, 0.4); break;
    case 'heart': [0, 4, 7, 11, 14].forEach((s, i) => tone(st(659, s), 0.4, 'sine', 0.1, 0, i * 0.06)); break;
    case 'out': [7, 3, 0, -5].forEach((s, i) => tone(st(392, s), 0.4, 'triangle', 0.1, 0, i * 0.12)); break;
    case 'topic': tone(st(523, 0), 0.12, 'square', 0.05); tone(st(523, 7), 0.12, 'square', 0.05, 0, 0.1); tone(st(523, 12), 0.35, 'square', 0.06, 0, 0.2); noise(0.3, 0.12, 6000, 0.8, 0.2); break;
    case 'faster': [0, 2, 4, 5, 7, 9, 11, 12].forEach((s, i) => tone(st(523, s), 0.06, 'square', 0.04, 0, i * 0.035)); break;
    case 'yourturn': tone(st(880, 0), 0.12, 'triangle', 0.12); tone(st(880, 5), 0.2, 'triangle', 0.12, 0, 0.09); break;
    case 'win': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(st(523, s), 0.6, 'triangle', 0.12, 0, i * 0.07)); break;
    case 'lose': [7, 4, 0, -5].forEach((s, i) => tone(st(392, s), 0.5, 'triangle', 0.12, 0, i * 0.14)); break;
  }
}
