import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';
// Sound: Kenney CC0 samples (engine, impacts, jumps) layered over a tiny synth and a looping tune.
// Samples are MP3 so every browser (Safari included) can decode them; if one fails the synth still plays.
let ctx = null;
let master = null;
let musicGain = null;
let muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.45; musicGain.connect(master);
    loadSamples();
  } catch (e) { ctx = null; }
}

const SAMPLE_FILES = ['engine', 'skid', 'impact', 'coin', 'jump', 'land', 'break'];
const buffers = {};
function loadSamples() {
  for (const n of SAMPLE_FILES) {
    fetch(`assets/audio/${n}.mp3`).then((r) => r.arrayBuffer()).then((a) => new Promise((ok, no) => ctx.decodeAudioData(a, ok, no)))
      .then((b) => { buffers[n] = b; if (n === 'engine') startEngine(); }).catch(() => {});
  }
}
function play(name, vol = 0.5, rate = 1) {
  if (!ctx || !buffers[name]) return false;
  const s = ctx.createBufferSource(); s.buffer = buffers[name]; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(g); g.connect(master); s.start();
  return true;
}

// engine hum for the kart you're driving: pitch follows speed
let engine = null;
function startEngine() {
  const s = ctx.createBufferSource(); s.buffer = buffers.engine; s.loop = true;
  // MP3 pads the start and end with silence: loop the middle so the hum never clicks
  s.loopStart = 0.05; s.loopEnd = buffers.engine.duration - 0.05;
  const g = ctx.createGain(); g.gain.value = 0;
  s.connect(g); g.connect(master); s.start();
  engine = { s, g };
}
export function setEngine(speed, on) {
  if (!engine) return;
  const t = ctx.currentTime;
  engine.s.playbackRate.setTargetAtTime(0.55 + Math.max(0, speed) / 42, t, 0.08);
  engine.g.gain.setTargetAtTime(on ? 0.05 + Math.min(1, Math.max(0, speed) / 40) * 0.07 : 0, t, 0.15);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

function tone(freq, dur, { type = 'square', vol = 0.2, slide = 0, delay = 0, dest = null } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(dest || master);
  o.start(t); o.stop(t + dur + 0.02);
}

const noiseBufs = new Map();
function noise(dur, vol = 0.2, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  // one noise buffer per length, made once: a fresh buffer (and a loop filling it) on every bump
  // made garbage the browser had to sweep up mid-race
  let buf = noiseBufs.get(len);
  if (!buf) {
    buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    noiseBufs.set(len, buf);
  }
  const s = ctx.createBufferSource(); s.buffer = buf;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(g); g.connect(master); s.start(t);
}

export const sfx = {
  coin: () => { if (play('coin', 0.35)) return; tone(988, 0.08, { type: 'square', vol: 0.12 }); tone(1319, 0.18, { type: 'square', vol: 0.12, delay: 0.07 }); },
  bump: () => { play('impact', 0.5); tone(140, 0.15, { type: 'sawtooth', vol: 0.25, slide: -80 }); noise(0.08, 0.15); },
  dash: () => tone(500, 0.07, { type: 'triangle', vol: 0.08, slide: -200 }),
  hop: () => { if (!play('jump', 0.4)) tone(300, 0.1, { type: 'triangle', vol: 0.15, slide: 300 }); },
  land: () => play('land', 0.35),
  skid: () => play('skid', 0.25),
  boost: () => { tone(200, 0.35, { type: 'sawtooth', vol: 0.15, slide: 700 }); },
  item: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.08, { vol: 0.1, delay: i * 0.05 })); },
  shock: () => { play('break', 0.45); tone(80, 0.5, { type: 'sine', vol: 0.4, slide: -40 }); noise(0.35, 0.3); },
  fall: () => tone(700, 0.7, { type: 'triangle', vol: 0.2, slide: -600 }),
  hit: () => { play('impact', 0.7, 0.8); play('break', 0.3); noise(0.25, 0.2); tone(120, 0.3, { type: 'square', vol: 0.2, slide: -60 }); },
  count: () => tone(440, 0.18, { type: 'square', vol: 0.18 }),
  go: () => tone(880, 0.4, { type: 'square', vol: 0.2 }),
  paint: () => tone(600 + Math.random() * 300, 0.04, { type: 'sine', vol: 0.03 }),
  win: () => { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'square', vol: 0.14, delay: i * 0.13 })); },
  lap: () => { tone(660, 0.12, { vol: 0.15 }); tone(880, 0.2, { vol: 0.15, delay: 0.12 }); },
  bad: () => tone(200, 0.3, { type: 'square', vol: 0.15, slide: -100 }),
};
// Horns: each player picks one. It sounds when they grab or steal the star and on the podium.
export const HORNS = {
  beep: { name: 'Beep beep', icon: '📯', play: (v) => { for (const d of [0, 0.2]) { tone(440, 0.16, { type: 'square', vol: 0.09 * v, delay: d }); tone(554, 0.16, { type: 'square', vol: 0.07 * v, delay: d }); } } },
  air: { name: 'Air horn', icon: '📢', play: (v) => { for (const f of [233, 277, 349]) tone(f, 0.55, { type: 'sawtooth', vol: 0.06 * v }); } },
  duck: { name: 'Duck', icon: '🦆', play: (v) => { for (const d of [0, 0.18]) { tone(700, 0.13, { type: 'square', vol: 0.08 * v, slide: -380, delay: d }); noise(0.06, 0.05 * v, d); } } },
  bell: { name: 'Bike bell', icon: '🔔', play: (v) => { for (const d of [0, 0.14]) { tone(2093, 0.45, { type: 'sine', vol: 0.09 * v, delay: d }); tone(2637, 0.3, { type: 'sine', vol: 0.05 * v, delay: d }); } } },
  clown: { name: 'Squeaky', icon: '🤡', play: (v) => { tone(500, 0.14, { type: 'triangle', vol: 0.12 * v, slide: 500 }); tone(1000, 0.16, { type: 'triangle', vol: 0.12 * v, slide: -550, delay: 0.15 }); } },
  toot: { name: 'Choo choo', icon: '🚂', play: (v) => { for (const d of [0, 0.32]) { tone(392, 0.28, { type: 'triangle', vol: 0.12 * v, delay: d }); tone(494, 0.28, { type: 'triangle', vol: 0.08 * v, delay: d }); } } },
};
let lastHorn = 0;
export function horn(id, vol = 1) {
  const now = performance.now(); if (now - lastHorn < 250) return; lastHorn = now;
  (HORNS[id] || HORNS.beep).play(vol);
}

// the same sound at most once every 60 ms: a pile-up of CPU karts used to fire a dozen identical
// bump sounds in one frame (all audio nodes the browser has to build and clean up)
for (const name of Object.keys(sfx)) {
  const fn = sfx[name]; let last = -1;
  sfx[name] = (...a) => { const now = performance.now(); if (now - last < 60) return; last = now; return fn(...a); };
}

// Original disco-funk soundtrack (shared/music.js + soundtracks.js). Each theme passes a root
// pitch, which picks the track and transposes it, so every level sounds a little different.
let music = null;
const variants = {};
export function startMusic(root = 220) {
  if (!ctx) return;
  if (!music) music = createMusic(ctx, musicGain);
  const T = SOUNDTRACKS.kart;
  if (root === 'menu') return music.play(T.menu);
  const midi = Math.round(69 + 12 * Math.log2(root / 440));
  const base = T.play[Math.abs(midi) % T.play.length];
  const key = 48 + (((midi % 12) + 12) % 12);
  const id = base.id + ':' + key;
  music.play(variants[id] ||= { ...base, id, key });
}
export function stopMusic() { music?.stop(); }
export function setMusicRate(r) { music?.setRate(r); }
export function musicState() { return music ? { song: music.song?.id || null, rate: music.rate, boost: music.boost } : null; }
