import { createMusic } from '../../shared/music.js';
import { SOUNDTRACKS } from '../../shared/soundtracks.js';
// All sound is synthesized with Web Audio (no files): engines, boost, hits, crowd, goal horn.
let ctx = null, master = null, crowd = null, crowdGain = null, noiseBuf = null;
let muted = false;
let musicOn = localStorage.getItem('tg-music') !== 'off', musicBus = null, matchNo = 0;
const engines = [];

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.7;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  musicBus = ctx.createGain(); musicBus.gain.value = musicOn ? 0.32 : 0; musicBus.connect(master);
  // crowd bed: filtered noise
  crowd = ctx.createBufferSource(); crowd.buffer = noiseBuf; crowd.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
  crowdGain = ctx.createGain(); crowdGain.gain.value = 0.0;
  crowd.connect(bp).connect(crowdGain).connect(master);
  crowd.start();
}
export function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.7; return muted; }
export function isMuted() { return muted; }

// ---- music: original stadium-rock soundtrack (shared/music.js + soundtracks.js), sits under the crowd
export function music(kind) {
  if (!ctx) return;
  if (!music.m) music.m = createMusic(ctx, musicBus);
  const T = SOUNDTRACKS['turbo-goal'];
  music.m.play(kind === 'match' ? T.play[matchNo++ % T.play.length] : T.menu);
}
export function setMusicRate(r) { music.m?.setRate(r); }
export function isMusicOn() { return musicOn; }
export function toggleMusic() { musicOn = !musicOn; localStorage.setItem('tg-music', musicOn ? 'on' : 'off'); if (musicBus) musicBus.gain.setTargetAtTime(musicOn ? 0.32 : 0, ctx.currentTime, 0.1); return musicOn; }
export function musicState() { const m = music.m; return m ? { song: m.song?.id || null, rate: m.rate, boost: m.boost } : null; }
export function setCrowd(level) { if (crowdGain) crowdGain.gain.setTargetAtTime(level * 0.06, ctx.currentTime, 0.3); }
export function crowdRoar(amount = 1, dur = 3) {
  if (!ctx) return;
  crowdGain.gain.cancelScheduledValues(ctx.currentTime);
  crowdGain.gain.setTargetAtTime(0.06 + 0.22 * amount, ctx.currentTime, 0.05);
  crowdGain.gain.setTargetAtTime(0.035, ctx.currentTime + dur, 0.8);
}

function noise(dur, freq, q, gain, type = 'bandpass', when = 0) {
  const t = ctx.currentTime + when;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
  return f;
}
function tone(type, f0, f1, dur, gain, when = 0) {
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export function sfx(name, v = 1) {
  if (!ctx || muted) return;
  switch (name) {
    case 'hit': {
      const s = Math.min(1, v / 30);
      tone('sine', 140 + s * 60, 45, 0.25, 0.25 + s * 0.5);
      noise(0.12, 1800 + s * 2000, 0.8, 0.15 + s * 0.4);
      tone('triangle', 600 + s * 500, 300, 0.12, 0.05 + s * 0.08);
      break;
    }
    case 'bounce': tone('sine', 90, 50, 0.2, Math.min(0.3, v / 60)); noise(0.06, 900, 1, Math.min(0.15, v / 80)); break;
    case 'jump': noise(0.15, 600, 0.7, 0.12); tone('sine', 180, 260, 0.1, 0.05); break;
    case 'dodge': noise(0.25, 1200, 0.5, 0.15); break;
    case 'land': tone('sine', 70, 40, 0.15, 0.12); break;
    case 'pad': tone('sine', 880, 1320, 0.12, 0.06); tone('sine', 1320, 1760, 0.1, 0.04, 0.05); break;
    case 'bigpad': [660, 880, 1320].forEach((f, i) => tone('triangle', f, f * 1.5, 0.18, 0.07, i * 0.05)); break;
    case 'bump': tone('square', 120, 60, 0.12, 0.12); noise(0.15, 500, 1, 0.3); break;
    case 'demo': {
      noise(0.9, 300, 0.4, 0.9, 'lowpass'); tone('sawtooth', 120, 30, 0.8, 0.3); noise(0.4, 3000, 0.4, 0.3);
      break;
    }
    case 'goal': {
      noise(1.6, 200, 0.5, 1.2, 'lowpass'); tone('sine', 80, 30, 1.2, 0.8);
      // stadium horn
      for (const f of [196, 247, 294]) tone('sawtooth', f, f, 1.6, 0.06, 0.25);
      crowdRoar(1, 4);
      break;
    }
    case 'count': tone('square', 660, 660, 0.12, 0.08); break;
    case 'go': tone('square', 990, 990, 0.35, 0.1); crowdRoar(0.4, 1); break;
    case 'save': crowdRoar(0.6, 1.5); tone('triangle', 520, 780, 0.2, 0.08); break;
    case 'whistle': tone('sine', 2200, 2100, 0.25, 0.12); tone('sine', 2200, 2050, 0.6, 0.12, 0.3); break;
    case 'click': tone('triangle', 900, 1200, 0.05, 0.05); break;
    case 'ooh': crowdRoar(0.45, 1.2); break;
    default: break;
  }
}

// engine loop per local player
export function engine(i, speed, boosting, active) {
  if (!ctx) return;
  let e = engines[i];
  if (!e) {
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
    const g = ctx.createGain(); g.gain.value = 0;
    o1.connect(lp); o2.connect(lp); lp.connect(g).connect(master);
    const bs = ctx.createBufferSource(); bs.buffer = noiseBuf; bs.loop = true;
    const bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 1400; bf.Q.value = 0.6;
    const bg = ctx.createGain(); bg.gain.value = 0;
    bs.connect(bf).connect(bg).connect(master);
    o1.start(); o2.start(); bs.start();
    e = engines[i] = { o1, o2, lp, g, bg };
  }
  const t = ctx.currentTime;
  const f = 45 + speed * 3.2;
  e.o1.frequency.setTargetAtTime(f, t, 0.05);
  e.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
  e.lp.frequency.setTargetAtTime(400 + speed * 40, t, 0.05);
  e.g.gain.setTargetAtTime(active ? 0.035 + Math.min(speed, 40) * 0.0012 : 0, t, 0.08);
  e.bg.gain.setTargetAtTime(active && boosting ? 0.09 : 0, t, 0.04);
}
export function stopEngines() { for (let i = 0; i < engines.length; i++) engine(i, 0, false, false); }
