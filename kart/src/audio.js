// Sound: Kenney CC0 samples (engine, impacts, jumps) layered over a tiny synth and a looping tune.
// If a sample can't load or decode (old Safari can't play .ogg), the synth sounds still play.
let ctx = null;
let master = null;
let musicGain = null;
let musicTimer = null;
let muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.12; musicGain.connect(master);
    loadSamples();
  } catch (e) { ctx = null; }
}

const SAMPLE_FILES = ['engine', 'skid', 'impact', 'coin', 'jump', 'land', 'break'];
const buffers = {};
function loadSamples() {
  for (const n of SAMPLE_FILES) {
    fetch(`assets/audio/${n}.ogg`).then((r) => r.arrayBuffer()).then((a) => new Promise((ok, no) => ctx.decodeAudioData(a, ok, no)))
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

function noise(dur, vol = 0.2, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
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

// A bouncy little loop. Each theme picks a root note so levels feel different.
export function startMusic(root = 220, tempo = 0.16) {
  stopMusic();
  if (!ctx) return;
  const scale = [0, 2, 4, 7, 9, 12, 14, 16];
  const bass = [0, 0, 7, 7, 5, 5, 4, 7];
  let step = 0;
  const f = (semi) => root * Math.pow(2, semi / 12);
  musicTimer = setInterval(() => {
    const bar = Math.floor(step / 8) % bass.length;
    if (step % 2 === 0) tone(f(bass[bar] - 12), tempo * 1.8, { type: 'triangle', vol: 0.5, dest: musicGain });
    if ((step * 5) % 3 !== 1) {
      const n = scale[(step * 3 + bar * 2) % scale.length];
      tone(f(n + bass[bar]), tempo * 0.9, { type: 'square', vol: 0.18, dest: musicGain });
    }
    if (step % 4 === 2) noise(0.04, 0.05);
    step++;
  }, tempo * 1000);
}

export function stopMusic() { if (musicTimer) clearInterval(musicTimer); musicTimer = null; }
