// Synthesized sound effects (no audio files). Distant sounds are quieter.
let ctx = null, master = null, noiseBuf = null;
let vol = +(localStorage.getItem('bf_vol') ?? 0.6);

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = vol;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { ctx = null; }
}
export function setVolume(v) { vol = v; localStorage.setItem('bf_vol', v); if (master) master.gain.value = v; }
export function getVolume() { return vol; }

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

const SHOT = {
  rifle: (v) => { noise(0.12, { vol: 0.5 * v, freq: 3200, sweep: -2600 }); tone(140, 0.08, { type: 'square', vol: 0.12 * v, slide: -80 }); },
  smg: (v) => { noise(0.07, { vol: 0.35 * v, freq: 4200, sweep: -3000 }); tone(220, 0.05, { type: 'square', vol: 0.07 * v, slide: -120 }); },
  scatter: (v) => { noise(0.3, { vol: 0.8 * v, freq: 1800, sweep: -1600 }); tone(70, 0.2, { type: 'sine', vol: 0.4 * v, slide: -30 }); },
  rail: (v) => { tone(1600, 0.35, { type: 'sawtooth', vol: 0.12 * v, slide: -1400 }); noise(0.25, { vol: 0.5 * v, freq: 5000, type: 'bandpass', q: 0.8, sweep: -4000 }); tone(60, 0.25, { vol: 0.35 * v }); },
  cannon: (v) => { noise(0.18, { vol: 0.7 * v, freq: 2400, sweep: -2000 }); tone(90, 0.15, { type: 'triangle', vol: 0.3 * v, slide: -40 }); },
};

export const sfx = {
  shot(w, dist = 0) { const v = 1 / (1 + dist * 0.06); (SHOT[w] || SHOT.rifle)(v); },
  hit(head) { tone(head ? 1500 : 1000, 0.06, { type: 'square', vol: 0.07 }); if (head) tone(2200, 0.08, { type: 'sine', vol: 0.08, delay: 0.03 }); },
  hurt() { noise(0.15, { vol: 0.25, freq: 600 }); tone(180, 0.15, { type: 'sawtooth', vol: 0.06, slide: -80 }); },
  kill() { tone(660, 0.1, { type: 'triangle', vol: 0.18 }); tone(990, 0.16, { type: 'triangle', vol: 0.18, delay: 0.07 }); },
  bounty() { [660, 880, 1320].forEach((f, i) => tone(f, 0.15, { type: 'triangle', vol: 0.18, delay: i * 0.07 })); },
  death() { tone(300, 0.5, { type: 'sawtooth', vol: 0.12, slide: -240 }); noise(0.4, { vol: 0.2, freq: 900 }); },
  jump() { tone(260, 0.08, { vol: 0.05, slide: 120 }); },
  land(k) { noise(0.08, { vol: 0.12 * k, freq: 500 }); },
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
