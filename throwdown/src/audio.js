// Fight sounds, synthesized live (no files): punches that thud, kicks that crack, blocks that slap,
// the bell, and a crowd that roars on knockdowns. Music comes from the shared soundtrack engine.
import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';

let ctx = null, master, sfxBus, musicBus, crowdGain, music = null, noiseBuf = null;
export const vol = { sfx: +(localStorage.getItem('td-sfx') ?? 0.9), music: +(localStorage.getItem('td-music') ?? 0.5) };
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = vol.music; musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // crowd bed: filtered noise, swells on big moments
  const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.5;
  crowdGain = ctx.createGain(); crowdGain.gain.value = 0.0;
  n.connect(bp); bp.connect(crowdGain); crowdGain.connect(sfxBus); n.start();
  music = createMusic(ctx, musicBus);
}
export function setVolumes(s, m) {
  vol.sfx = s; vol.music = m; localStorage.setItem('td-sfx', s); localStorage.setItem('td-music', m);
  if (sfxBus) { sfxBus.gain.value = s; musicBus.gain.value = m; }
}
export function playMusic(which = 'menu', i = 0) {
  if (!music) return; const S = SOUNDTRACKS.throwdown; if (!S) return;
  music.play(which === 'menu' ? S.menu : S.play[i % S.play.length]);
}
export function stopMusic() { if (music) music.stop(); }
export function setMusicRate(r) { if (music && music.setRate) music.setRate(r); }
export function crowd(level, t = 0.4) { if (!ctx) return; crowdGain.gain.cancelScheduledValues(ctx.currentTime); crowdGain.gain.setTargetAtTime(level * 0.18, ctx.currentTime, t); }

function noise(t0, dur, f, q, g, type = 'bandpass') {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const gn = ctx.createGain(); gn.gain.setValueAtTime(g, t0); gn.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  s.connect(fl); fl.connect(gn); gn.connect(sfxBus); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
}
function tone(t0, dur, f0, f1, g, type = 'sine') {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const gn = ctx.createGain(); gn.gain.setValueAtTime(g, t0); gn.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(gn); gn.connect(sfxBus); o.start(t0); o.stop(t0 + dur + 0.05);
}
export function sfx(name, power = 1) {
  if (!ctx) return; const t = ctx.currentTime;
  switch (name) {
    case 'swing': noise(t, 0.16, 1400 + power * 600, 0.8, 0.12 * power); break;
    case 'hit': tone(t, 0.12, 150 + Math.random() * 30, 55, 0.7 * power); noise(t, 0.09, 2200, 0.6, 0.45 * power); noise(t, 0.22, 400, 1, 0.25 * power, 'lowpass'); tone(t + 0.005, 0.16, 75, 38, 0.55 * power); break;
    case 'heavy': tone(t, 0.2, 120, 40, 0.9); noise(t, 0.12, 1800, 0.5, 0.6); noise(t, 0.35, 300, 1, 0.4, 'lowpass'); tone(t + 0.008, 0.28, 62, 30, 0.8); noise(t + 0.01, 0.05, 5200, 1.4, 0.25); break;
    case 'block': tone(t, 0.06, 420, 200, 0.25, 'triangle'); noise(t, 0.07, 3200, 1.2, 0.3); break;
    case 'dodge': noise(t, 0.2, 900, 0.7, 0.12); break;
    case 'counter': tone(t, 0.25, 880, 1320, 0.15, 'square'); break;
    case 'surge': tone(t, 0.6, 110, 440, 0.3, 'sawtooth'); noise(t, 0.6, 600, 0.6, 0.25); break;
    case 'bell': for (let k = 0; k < (power > 1 ? 3 : 1); k++) { const s = t + k * 0.32; tone(s, 1.4, 1180, 1160, 0.28); tone(s, 1.2, 2360, 2300, 0.1); tone(s, 0.9, 3540, 3500, 0.05); } break;
    case 'thud': tone(t, 0.35, 90, 30, 0.9); noise(t, 0.3, 250, 1, 0.5, 'lowpass'); break;
    case 'step': noise(t, 0.05, 500, 1, 0.05, 'lowpass'); break;
    case 'click': tone(t, 0.04, 900, 700, 0.08, 'triangle'); break;
  }
}
