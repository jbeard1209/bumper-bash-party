// Tiny synth for sound effects and a looping background tune. No audio files needed.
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
  } catch (e) { ctx = null; }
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
  coin: () => { tone(988, 0.08, { type: 'square', vol: 0.12 }); tone(1319, 0.18, { type: 'square', vol: 0.12, delay: 0.07 }); },
  bump: () => { tone(140, 0.15, { type: 'sawtooth', vol: 0.25, slide: -80 }); noise(0.08, 0.15); },
  dash: () => tone(500, 0.07, { type: 'triangle', vol: 0.08, slide: -200 }),
  hop: () => tone(300, 0.1, { type: 'triangle', vol: 0.15, slide: 300 }),
  boost: () => { tone(200, 0.35, { type: 'sawtooth', vol: 0.15, slide: 700 }); },
  item: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.08, { vol: 0.1, delay: i * 0.05 })); },
  shock: () => { tone(80, 0.5, { type: 'sine', vol: 0.4, slide: -40 }); noise(0.35, 0.3); },
  fall: () => tone(700, 0.7, { type: 'triangle', vol: 0.2, slide: -600 }),
  hit: () => { noise(0.25, 0.35); tone(120, 0.3, { type: 'square', vol: 0.2, slide: -60 }); },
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
