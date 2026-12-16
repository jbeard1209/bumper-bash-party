// Sound: Kenney CC0 samples + small synthesized effects and a light background groove.
let ctx = null, master = null, sfxGain = null, musicGain = null;
const buffers = {};
export const audioSettings = { sfx: +(localStorage.getItem('sf_sfx') ?? 0.8), music: +(localStorage.getItem('sf_music') ?? 0.35) };
export function saveAudio() { localStorage.setItem('sf_sfx', audioSettings.sfx); localStorage.setItem('sf_music', audioSettings.music); applyVolumes(); }

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = ctx.createGain(); master.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.connect(master);
  sfxGain = ctx.createGain(); sfxGain.connect(comp);
  musicGain = ctx.createGain(); musicGain.connect(comp);
  applyVolumes();
  for (const n of ['shot', 'ko', 'hurt', 'click', 'pickup', 'dodge', 'land', 'fall']) {
    fetch(`assets/sfx/${n}.mp3`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((d) => { buffers[n] = d; }).catch(() => {});
  }
}
function applyVolumes() { if (!ctx) return; sfxGain.gain.value = audioSettings.sfx; musicGain.gain.value = audioSettings.music * 0.5; }

function sample(name, vol = 1, rate = 1) {
  if (!ctx || !buffers[name]) return;
  const s = ctx.createBufferSource(); s.buffer = buffers[name]; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  const g = ctx.createGain(); g.gain.value = vol; s.connect(g); g.connect(sfxGain); s.start();
}
function tone(freq, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(sfxGain); o.start(t); o.stop(t + dur + 0.02);
}
let noiseBuf = null;
function noise(dur, vol = 0.2, freq = 1200, q = 1, delay = 0, dest) {
  if (!ctx) return;
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(dest || sfxGain); s.start(t, Math.random() * 0.5); s.stop(t + dur);
}

const SHOT = {
  nova: () => { tone(1400, 0.12, 'sawtooth', 0.08, 0.4); sample('shot', 0.35, 1.4); },
  tusk: () => { noise(0.18, 0.4, 900, 0.8); sample('shot', 0.4, 0.75); },
  pip: () => { tone(500, 0.15, 'triangle', 0.15, 2); },
  ember: () => { noise(0.3, 0.25, 600, 0.5); },
  moss: () => { tone(700, 0.12, 'sine', 0.15, 1.6); },
  vex: () => { noise(0.12, 0.3, 3500, 2); tone(900, 0.08, 'sawtooth', 0.05, 0.5); },
  tide: () => { noise(0.25, 0.25, 500, 1.5); tone(300, 0.25, 'sine', 0.1, 0.6); },
  gizmo: () => { sample('shot', 0.3, 1.2); },
};

export function sfx(name, opts = {}) {
  if (!ctx) return;
  const v = opts.vol ?? 1;
  switch (name) {
    case 'shot': (SHOT[opts.hero] || SHOT.nova)(); break;
    case 'turret': sample('shot', 0.15, 1.8); break;
    case 'hit': tone(220 + Math.random() * 60, 0.07, 'square', 0.05 * v); break;
    case 'hurt': sample('hurt', 0.6 * v); break;
    case 'boom': noise(0.5, 0.5 * v, 160, 0.7); tone(90, 0.4, 'sine', 0.3 * v, 0.4); break;
    case 'bigboom': noise(0.9, 0.7, 120, 0.6); tone(70, 0.7, 'sine', 0.45, 0.35); break;
    case 'super': tone(440, 0.12, 'square', 0.08); tone(660, 0.12, 'square', 0.08, 0, 0.08); tone(990, 0.25, 'square', 0.08, 0, 0.16); break;
    case 'superReady': tone(880, 0.1, 'sine', 0.12); tone(1320, 0.18, 'sine', 0.12, 0, 0.09); break;
    case 'ko': sample('ko', 0.7); break;
    case 'myko': sample('fall', 0.8); tone(400, 0.6, 'triangle', 0.15, 0.3); break;
    case 'pickup': sample('pickup', 0.6, opts.kind === 'cube' ? 0.8 : 1.2); break;
    case 'dodge': sample('dodge', 0.6); noise(0.15, 0.12, 2000, 0.6); break;
    case 'wall': noise(0.35, 0.4, 300, 0.8); sample('land', 0.6, 0.7); break;
    case 'heal': tone(660, 0.15, 'sine', 0.06, 1.5); break;
    case 'click': sample('click', 0.5); break;
    case 'beep': tone(opts.f || 880, 0.12, 'square', 0.08); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.15, 0, i * 0.12)); break;
    case 'lose': [392, 330, 262].forEach((f, i) => tone(f, 0.4, 'triangle', 0.13, 0, i * 0.16)); break;
    case 'spawn': tone(300, 0.25, 'sine', 0.1, 3); break;
  }
}

// ---------- music: a small upbeat loop built from synth voices ----------
let musicTimer = null, step = 0, nextT = 0, rate = 1;
export function setMusicRate(r) { rate = r; }
const BPM = 112, STEP = 60 / BPM / 4;
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
function mnote(freq, t, dur, type, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = type; o.frequency.value = freq; f.type = 'lowpass'; f.frequency.value = 1800;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); f.connect(g); g.connect(musicGain); o.start(t); o.stop(t + dur + 0.05);
}
function kick(t) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g); g.connect(musicGain); o.start(t); o.stop(t + 0.22); }
function schedule() {
  while (nextT < ctx.currentTime + 0.15) {
    const bar = Math.floor(step / 16) % 4, s = step % 16, ch = CHORDS[bar];
    if (s % 4 === 0) kick(nextT);
    if (s % 8 === 4) noise(0.12, 0.18, 2500, 0.7, nextT - ctx.currentTime, musicGain);
    if (s % 2 === 1) noise(0.04, 0.06, 8000, 1, nextT - ctx.currentTime, musicGain);
    if (s % 4 === 0 || s === 6 || s === 14) mnote(mtof(ch[0] - 24), nextT, STEP * 1.8, 'triangle', 0.22);
    if ([0, 3, 6, 10, 12].includes(s)) mnote(mtof(ch[(s / 3 | 0) % 3] + 12), nextT, STEP * 1.2, 'square', 0.035);
    if (s === 0) for (const n of ch) mnote(mtof(n), nextT, STEP * 14, 'sawtooth', 0.018);
    nextT += STEP / rate; step++;
  }
}
export function startMusic() {
  if (!ctx || musicTimer) return;
  nextT = ctx.currentTime + 0.05; step = 0;
  musicTimer = setInterval(schedule, 50);
}
export function stopMusic() { clearInterval(musicTimer); musicTimer = null; rate = 1; }
