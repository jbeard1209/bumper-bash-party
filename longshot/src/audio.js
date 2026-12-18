// Sound for Long Shot: small synthesized effects plus the game's own soundtrack (shared/music.js).
import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';

const KEY = 'longshot.sound';
let on = localStorage.getItem(KEY) !== 'off';
let ctx = null, master = null, sfxBus = null, music = null, musicGain = null, current = null;

function ensure() {
  if (ctx || !on) return ctx;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.32; musicGain.connect(master);
    music = createMusic(ctx, musicGain);
  } catch { ctx = null; }
  return ctx;
}
// browsers need a tap or key before sound can start
export function unlock() { if (!on) return; ensure(); if (ctx && ctx.state !== 'running') ctx.resume(); if (current && music && !music._playing) playSong(current); }
export function soundOn() { return on; }
export function setSound(v) {
  on = v; localStorage.setItem(KEY, v ? 'on' : 'off');
  if (!v && music) { music.stop(); music._playing = false; }
  if (v) { ensure(); ctx && ctx.resume(); if (current) playSong(current); }
}
function playSong(which) {
  const T = SOUNDTRACKS.longshot; if (!T || !music || !ctx || ctx.state !== 'running') return;
  const song = which === 'menu' ? T.menu : T.play[0];
  music.play(song); music._playing = true;
}
export function setMusic(which) { if (current === which) return; current = which; if (on && ensure()) playSong(which); }
export function musicLevel(v) { if (musicGain && ctx) musicGain.gain.setTargetAtTime(v, ctx.currentTime, 0.3); }

function tone(f, d, { type = 'sine', v = 0.2, slide = 1, at = 0 } = {}) {
  if (!(f > 0)) return;
  if (!on || !ensure() || ctx.state !== 'running') return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + d + 0.05);
}
function noise(d, from, to, v = 0.15, at = 0) {
  if (!on || !ensure() || ctx.state !== 'running') return;
  const t = ctx.currentTime + at, n = ctx.createBufferSource(), b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * d), ctx.sampleRate);
  const a = b.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
  n.buffer = b; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + d);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + d * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  n.connect(f); f.connect(g); g.connect(sfxBus); n.start(t);
}
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1568, 1760];
const sfxRaw = {
  click: () => tone(880, 0.05, { type: 'triangle', v: 0.08, slide: 1.3 }),
  key: () => tone(1500 + Math.random() * 200, 0.015, { type: 'square', v: 0.012 }),
  tick: (urgent) => tone(urgent ? 1320 : 990, 0.04, { type: 'square', v: urgent ? 0.07 : 0.04 }),
  wrong: () => { tone(220, 0.16, { type: 'sawtooth', v: 0.09, slide: 0.7 }); tone(165, 0.22, { type: 'square', v: 0.05, slide: 0.8, at: 0.06 }); },
  again: () => { tone(440, 0.07, { type: 'triangle', v: 0.08 }); tone(440, 0.07, { type: 'triangle', v: 0.08, at: 0.1 }); },
  pass: () => tone(330, 0.25, { type: 'triangle', v: 0.1, slide: 0.6 }),
  timeout: () => { tone(392, 0.2, { type: 'triangle', v: 0.12 }); tone(311, 0.2, { type: 'triangle', v: 0.12, at: 0.18 }); tone(262, 0.4, { type: 'triangle', v: 0.12, at: 0.36 }); },
  // higher tiers climb further up the scale and add a launch whoosh
  hit: (tier) => {
    noise(0.35 + tier * 0.08, 400, 2400 + tier * 600, 0.05 + tier * 0.02);
    for (let i = 0; i < Math.min(tier + 1, 6); i++) tone(SCALE[Math.min(SCALE.length - 1, i + Math.max(0, tier - 3))], 0.22 + i * 0.03, { type: 'triangle', v: 0.13, at: i * 0.07 });
    if (tier >= 6) { tone(1568, 0.9, { type: 'sine', v: 0.12, at: 0.45 }); tone(2093, 1.1, { type: 'sine', v: 0.08, at: 0.55 }); noise(1.2, 300, 6000, 0.12, 0.35); }
  },
  launch: () => { noise(0.9, 200, 3000, 0.14); tone(110, 0.8, { type: 'sawtooth', v: 0.05, slide: 2.5 }); },
  turn: () => { tone(660, 0.1, { type: 'triangle', v: 0.1 }); tone(990, 0.16, { type: 'triangle', v: 0.1, at: 0.1 }); },
  fanfare: () => [0, 4, 7, 12].forEach((s, i) => tone(523.25 * Math.pow(2, s / 12), 0.35, { type: 'triangle', v: 0.12, at: i * 0.12 })),
};

// every effect is wrapped: a sound problem must never stop the game
export const sfx = Object.fromEntries(Object.entries(sfxRaw).map(([k, f]) => [k, (...a) => { try { f(...a); } catch (e) { console.warn('sfx', k, e); } }]));
