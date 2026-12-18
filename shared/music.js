// Procedural soundtrack engine shared by all games.
//
// Every note is synthesized live with Web Audio from the song specs in
// soundtracks.js, and every melody is composed by a seeded generator, so the
// music is entirely original and has no samples, files or licences to worry about.
//
//   const music = createMusic(ctx, musicBusNode);
//   music.play(SOUNDTRACKS.boxfire.play[0]);   // crossfades from whatever was playing
//   music.setRate(1.12);                         // final-stretch speed-up from tension.js
//   music.stop();
//
// A song is a loop of sections (intro, verse, chorus, breakdown...). Each section
// has an energy level and each part only plays at or above its energy, so the
// arrangement builds and drops on its own. setRate() above 1 also raises the
// energy (more drums, extra layers, a crash and riser), so the last 30 seconds
// feel bigger as well as faster.

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  mixo: [0, 2, 4, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// ---------------------------------------------------------------- shared resources
const RES = new WeakMap();
function res(ctx) {
  let r = RES.get(ctx);
  if (r) return r;
  const sr = ctx.sampleRate;
  const noise = ctx.createBuffer(1, sr * 2, sr);
  { const d = noise.getChannelData(0); let s = 12345; for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x3fffffff) - 1; } }
  const ir = ctx.createBuffer(2, Math.floor(sr * 2.2), sr);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let s = 777 + c; for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; const x = i / d.length; d[i] = ((s / 0x3fffffff) - 1) * Math.pow(1 - x, 2.6) * (i < sr * 0.012 ? i / (sr * 0.012) : 1); } }
  const pulse = (duty) => { const n = 32, re = new Float32Array(n), im = new Float32Array(n); for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty); return ctx.createPeriodicWave(re, im); };
  const curve = (amt) => { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * amt) / Math.tanh(amt); } return c; };
  r = { noise, ir, p25: pulse(0.25), p12: pulse(0.125), soft: curve(2), hard: curve(7) };
  RES.set(ctx, r);
  return r;
}

// ---------------------------------------------------------------- voices
// Each voice: (V, t, midi, dur, vel, P) where V = { ctx, r, out } and P = track params.
function osc(V, type, f, t, end, detune = 0) {
  const o = V.ctx.createOscillator();
  if (type === 'p25') o.setPeriodicWave(V.r.p25); else if (type === 'p12') o.setPeriodicWave(V.r.p12); else o.type = type;
  o.frequency.value = f; if (detune) o.detune.value = detune;
  o.start(t); o.stop(end); return o;
}
function gainEnv(V, t, a, peak, dec, sus, dur, rel) {
  const g = V.ctx.createGain(), p = g.gain;
  p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a);
  if (sus < 1) p.setTargetAtTime(peak * sus, t + a, dec / 3);
  p.setTargetAtTime(0, t + Math.max(dur, a), rel / 4);
  return g;
}
function lp(V, f, q = 0.7, type = 'lowpass') { const b = V.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
function noiseSrc(V, t, end) { const s = V.ctx.createBufferSource(); s.buffer = V.r.noise; s.loop = true; s.start(t, Math.random() * 1.5); s.stop(end); return s; }
function shaper(V, kind = 'soft') { const w = V.ctx.createWaveShaper(); w.curve = V.r[kind]; return w; }
function vib(V, o, t, end, depth = 12, speed = 5.5, delay = 0.18) {
  const l = V.ctx.createOscillator(), g = V.ctx.createGain();
  l.frequency.value = speed; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(depth, t + delay + 0.15);
  l.connect(g); for (const x of [].concat(o)) g.connect(x.detune); l.start(t); l.stop(end);
}
function noiseHit(V, t, vel, { type = 'highpass', f = 7000, q = 0.8, dec = 0.05, a = 0.001, out = V.out } = {}) {
  const end = t + dec * 5 + 0.05, s = noiseSrc(V, t, end), b = lp(V, f, q, type), g = V.ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + a); g.gain.setTargetAtTime(0, t + a, dec);
  s.connect(b); b.connect(g); g.connect(out);
}
function tonePerc(V, t, vel, f0, f1, dec, type = 'sine', sweep = 0.1, out = V.out) {
  const end = t + dec * 5 + 0.05, o = osc(V, type, f0, t, end), g = V.ctx.createGain();
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
  g.gain.setValueAtTime(vel, t); g.gain.setTargetAtTime(0, t + 0.004, dec);
  o.connect(g); g.connect(out);
}

const DRUMS = {
  kick(V, t, v, P) { const k = P.tune || 1; tonePerc(V, t, v * 1.1, 165 * k, 44 * k, P.len || 0.09, 'sine', 0.09); noiseHit(V, t, v * 0.25, { f: 2500, dec: 0.006 }); },
  boom(V, t, v, P) { const k = P.tune || 1; const w = shaper(V, 'soft'); w.connect(V.out); tonePerc(V, t, v * 1.2, 120 * k, 38 * k, 0.28, 'sine', 0.16, w); noiseHit(V, t, v * 0.2, { f: 1800, dec: 0.008 }); },
  snare(V, t, v, P) { noiseHit(V, t, v * 0.7, { type: 'bandpass', f: P.f || 2200, q: 0.6, dec: P.len || 0.06 }); noiseHit(V, t, v * 0.3, { f: 6000, dec: 0.03 }); tonePerc(V, t, v * 0.45, 230, 170, 0.04, 'triangle', 0.05); },
  clap(V, t, v) { for (let i = 0; i < 3; i++) noiseHit(V, t + i * 0.011, v * (i === 2 ? 0.7 : 0.45), { type: 'bandpass', f: 1300, q: 1.2, dec: i === 2 ? 0.07 : 0.006 }); },
  hat(V, t, v, P) { noiseHit(V, t, v * 0.32, { f: P.f || 8500, dec: P.len || 0.018 }); },
  ohat(V, t, v) { noiseHit(V, t, v * 0.25, { f: 7500, dec: 0.12 }); },
  shaker(V, t, v) { noiseHit(V, t, v * 0.22, { type: 'bandpass', f: 6500, q: 1, dec: 0.03, a: 0.012 }); },
  ride(V, t, v) { noiseHit(V, t, v * 0.12, { type: 'bandpass', f: 9000, q: 2, dec: 0.25 }); tonePerc(V, t, v * 0.03, 3200, 3100, 0.2, 'square', 0.2); },
  rim(V, t, v) { tonePerc(V, t, v * 0.35, 1700, 1600, 0.012, 'triangle', 0.01); noiseHit(V, t, v * 0.2, { type: 'bandpass', f: 3000, q: 3, dec: 0.01 }); },
  tom(V, t, v, P) { tonePerc(V, t, v * 0.8, 160 * (P.tune || 1), 90 * (P.tune || 1), 0.12, 'sine', 0.2); },
  taiko(V, t, v, P) { const k = P.tune || 1; tonePerc(V, t, v * 1.0, 110 * k, 52 * k, 0.22, 'sine', 0.12); noiseHit(V, t, v * 0.5, { type: 'lowpass', f: 600, dec: 0.05 }); noiseHit(V, t, v * 0.15, { type: 'bandpass', f: 2000, dec: 0.01 }); },
  crash(V, t, v) { noiseHit(V, t, v * 0.22, { f: 5000, dec: 0.45 }); noiseHit(V, t, v * 0.1, { type: 'bandpass', f: 9000, q: 1, dec: 0.8 }); },
  cowbell(V, t, v) { const g = V.ctx.createGain(), b = lp(V, 2600, 2, 'bandpass'); g.gain.setValueAtTime(v * 0.12, t); g.gain.setTargetAtTime(0, t + 0.01, 0.06); const e = t + 0.4; osc(V, 'square', 560, t, e).connect(b); osc(V, 'square', 845, t, e).connect(b); b.connect(g); g.connect(V.out); },
  stomp(V, t, v) { tonePerc(V, t, v * 1.1, 95, 45, 0.12, 'sine', 0.08); noiseHit(V, t, v * 0.6, { type: 'lowpass', f: 450, dec: 0.06 }); noiseHit(V, t, v * 0.2, { type: 'bandpass', f: 1500, dec: 0.02 }); },
  snap(V, t, v) { noiseHit(V, t, v * 0.5, { type: 'bandpass', f: 2800, q: 2.5, dec: 0.012 }); },
  chipnoise(V, t, v) { noiseHit(V, t, v * 0.35, { type: 'bandpass', f: 4000, q: 0.5, dec: 0.025 }); },
  chipkick(V, t, v) { tonePerc(V, t, v * 0.5, 220, 50, 0.06, 'p25', 0.05); },
  woodblock(V, t, v) { tonePerc(V, t, v * 0.4, 1100, 1050, 0.03, 'sine', 0.02); tonePerc(V, t, v * 0.15, 2700, 2600, 0.015, 'sine', 0.02); },
  perc(V, t, v, P) { const k = P.tune || 1; tonePerc(V, t, v * 0.45, 420 * k, 360 * k, 0.05, 'sine', 0.03); noiseHit(V, t, v * 0.15, { type: 'bandpass', f: 3500 * k, q: 2, dec: 0.015 }); },
  conga(V, t, v, P) { const k = P.tune || 1; tonePerc(V, t, v * 0.55, 260 * k, 210 * k, 0.07, 'sine', 0.04); noiseHit(V, t, v * 0.1, { type: 'bandpass', f: 1800, q: 2, dec: 0.01 }); },
  whistle(V, t, v) { const e = t + 0.25, o = osc(V, 'sine', 2600, t, e), g = gainEnv(V, t, 0.01, v * 0.08, 0.1, 0.8, 0.12, 0.05); vib(V, o, t, e, 60, 28, 0); o.connect(g); g.connect(V.out); },
};

function sawStack(V, f, t, end, n, spread, type = 'sawtooth') { const o = []; for (let i = 0; i < n; i++) o.push(osc(V, type, f, t, end, n === 1 ? 0 : (i / (n - 1) * 2 - 1) * spread)); return o; }

const INSTR = {
  // ---- bass
  sub(V, t, m, d, v, P) { const e = t + d + 0.3, o = osc(V, 'sine', mtof(m), t, e), o2 = osc(V, 'triangle', mtof(m), t, e), g = gainEnv(V, t, 0.006, v * 0.9, 0.3, 0.85, d, 0.08), g2 = V.ctx.createGain(); g2.gain.value = 0.25; o.connect(g); o2.connect(g2); g2.connect(g); g.connect(V.out); },
  reese(V, t, m, d, v, P) { const e = t + d + 0.3, f = mtof(m), os = sawStack(V, f, t, e, 2, 14), fl = lp(V, (P.cut || 520) * (0.8 + v * 0.4), 3), g = gainEnv(V, t, 0.008, v * 0.42, 0.3, 0.9, d, 0.06); const s = osc(V, 'sine', f, t, e), sg = V.ctx.createGain(); sg.gain.value = 0.9; s.connect(sg); sg.connect(g); for (const o of os) o.connect(fl); const w = shaper(V, 'soft'); fl.connect(w); w.connect(g); g.connect(V.out);
    const l = V.ctx.createOscillator(), lg = V.ctx.createGain(); l.frequency.value = P.lfo || 0.5; lg.gain.value = (P.cut || 520) * 0.5; l.connect(lg); lg.connect(fl.frequency); l.start(t); l.stop(e); },
  pluckbass(V, t, m, d, v, P) { const e = t + d + 0.3, o = osc(V, 'sawtooth', mtof(m), t, e), s = osc(V, 'sine', mtof(m), t, e), fl = lp(V, 200, 5), g = gainEnv(V, t, 0.004, v * 0.55, 0.2, 0.6, d, 0.05); fl.frequency.setValueAtTime(P.cut || 2600, t); fl.frequency.setTargetAtTime(220, t, 0.06); o.connect(fl); fl.connect(g); s.connect(g); g.connect(V.out); },
  slap(V, t, m, d, v, P) { const e = t + d + 0.3, f = mtof(m), o = osc(V, 'sawtooth', f, t, e), s = osc(V, 'sine', f, t, e), fl = lp(V, 300, 4), g = gainEnv(V, t, 0.002, v * 0.6, 0.12, 0.45, d * 0.9, 0.04); o.frequency.setValueAtTime(f * 1.02, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.03); fl.frequency.setValueAtTime(3200 * v, t); fl.frequency.setTargetAtTime(350, t, 0.04); o.connect(fl); fl.connect(g); s.connect(g); g.connect(V.out); },
  acid(V, t, m, d, v, P) { const e = t + d + 0.3, o = osc(V, 'sawtooth', mtof(m), t, e), fl = lp(V, 300, 13), g = gainEnv(V, t, 0.003, v * 0.3, 0.1, 0.8, d, 0.03); fl.frequency.setValueAtTime(300, t); fl.frequency.linearRampToValueAtTime((P.cut || 1800) * v + 300, t + 0.015); fl.frequency.setTargetAtTime(280, t + 0.015, 0.09); const w = shaper(V, 'soft'); o.connect(fl); fl.connect(w); w.connect(g); g.connect(V.out); },
  tuba(V, t, m, d, v, P) { const e = t + d + 0.3, o = osc(V, 'sawtooth', mtof(m), t, e), s = osc(V, 'sine', mtof(m), t, e), fl = lp(V, 120, 1.5), g = gainEnv(V, t, 0.03, v * 0.6, 0.2, 0.75, d * 0.85, 0.06); fl.frequency.setValueAtTime(150, t); fl.frequency.linearRampToValueAtTime(700, t + 0.04); fl.frequency.setTargetAtTime(420, t + 0.04, 0.1); o.connect(fl); fl.connect(g); s.connect(g); g.connect(V.out); },
  wobble(V, t, m, d, v, P) { const e = t + d + 0.3, f = mtof(m), os = [osc(V, 'sawtooth', f, t, e, -8), osc(V, 'square', f, t, e, 8)], fl = lp(V, 600, 6), g = gainEnv(V, t, 0.005, v * 0.38, 0.2, 0.95, d, 0.05), s = osc(V, 'sine', f, t, e); for (const o of os) o.connect(fl); fl.connect(g); s.connect(g); g.connect(V.out);
    const l = V.ctx.createOscillator(), lg = V.ctx.createGain(); l.type = 'triangle'; l.frequency.value = (P.wob || 2) * V.bps; lg.gain.value = 1100; l.connect(lg); lg.connect(fl.frequency); fl.frequency.value = 1000; l.start(t); l.stop(e); },
  upright(V, t, m, d, v, P) { const e = t + d + 0.4, o = osc(V, 'triangle', mtof(m), t, e), s = osc(V, 'sine', mtof(m) * 2, t, e), g = gainEnv(V, t, 0.005, v * 0.75, 0.25, 0.35, d, 0.08), sg = V.ctx.createGain(); sg.gain.setValueAtTime(0.25, t); sg.gain.setTargetAtTime(0, t, 0.05); o.connect(g); s.connect(sg); sg.connect(g); g.connect(V.out); },
  // trap 808: long sine with drive, a punchy pitch drop, and a glide from the previous note when they touch
  '808'(V, t, m, d, v, P) {
    const e = t + d + 0.5, f = mtof(m), o = osc(V, 'sine', f, t, e), pre = V.ctx.createGain(), w = shaper(V, P.dist ? 'hard' : 'soft'), g = gainEnv(V, t, 0.004, v * 0.8, 0.6, P.sus ?? 0.7, d, 0.12);
    const from = P._glideFrom ? mtof(P._glideFrom) : f * 1.9;
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(f, t + (P._glideFrom ? 0.07 : 0.03));
    pre.gain.value = P.dist ? 2.2 : 1.3; o.connect(pre); pre.connect(w); w.connect(g); g.connect(V.out);
    noiseHit(V, t, v * 0.12, { type: 'lowpass', f: 1200, dec: 0.008 });
  },
  chipbass(V, t, m, d, v) { const e = t + d + 0.1, o = osc(V, 'triangle', mtof(m), t, e), g = gainEnv(V, t, 0.002, v * 0.8, 0.1, 1, d * 0.9, 0.01); o.connect(g); g.connect(V.out); },

  // ---- chords / keys
  pad(V, t, m, d, v, P) { const e = t + d + 1.2, os = sawStack(V, mtof(m), t, e, 3, 12), fl = lp(V, P.cut || 1300, 0.8), g = gainEnv(V, t, P.att || 0.35, v * 0.09, 0.5, 0.9, d, 1.0); for (const o of os) o.connect(fl); fl.connect(g); g.connect(V.out); },
  warm(V, t, m, d, v, P) { const e = t + d + 1.2, os = sawStack(V, mtof(m), t, e, 2, 9, 'triangle'), fl = lp(V, P.cut || 1800), g = gainEnv(V, t, P.att || 0.25, v * 0.14, 0.4, 0.9, d, 0.9); vib(V, os, t, e, 6, 4.5, 0.3); for (const o of os) o.connect(fl); fl.connect(g); g.connect(V.out); },
  strings(V, t, m, d, v, P) { const e = t + d + 1, os = sawStack(V, mtof(m), t, e, 3, 9), fl = lp(V, P.cut || 2600, 0.6), g = gainEnv(V, t, P.att || 0.16, v * 0.075, 0.4, 0.9, d, 0.5); vib(V, os, t, e, 9, 5.2, 0.25); for (const o of os) o.connect(fl); fl.connect(g); g.connect(V.out); },
  stab(V, t, m, d, v, P) { const e = t + d + 0.3, os = [osc(V, 'sawtooth', mtof(m), t, e, -7), osc(V, 'square', mtof(m), t, e, 7)], fl = lp(V, 800, 2), g = gainEnv(V, t, 0.004, v * 0.1, 0.12, 0.35, d, 0.08); fl.frequency.setValueAtTime(P.cut || 4500, t); fl.frequency.setTargetAtTime(700, t, 0.07); for (const o of os) o.connect(fl); fl.connect(g); g.connect(V.out); },
  organ(V, t, m, d, v, P) { const e = t + d + 0.2, f = mtof(m), g = gainEnv(V, t, 0.01, v * 0.07, 0.1, 1, d, 0.06); [1, 2, 3, 4].forEach((h, i) => { const o = osc(V, 'sine', f * h, t, e), og = V.ctx.createGain(); og.gain.value = [1, 0.6, 0.35, 0.25][i]; o.connect(og); og.connect(g); }); g.connect(V.out); },
  epiano(V, t, m, d, v, P) { const e = t + d + 1.2, f = mtof(m), c = osc(V, 'sine', f, t, e), mo = osc(V, 'sine', f, t, e), mg = V.ctx.createGain(), g = gainEnv(V, t, 0.004, v * 0.16, 0.9, 0.3, d, 0.4); mg.gain.setValueAtTime(f * 2.2 * v, t); mg.gain.setTargetAtTime(f * 0.2, t, 0.12); mo.connect(mg); mg.connect(c.frequency); c.connect(g); g.connect(V.out); const tr = V.ctx.createOscillator(), tg = V.ctx.createGain(); tr.frequency.value = 4.2; tg.gain.value = 0.25 * v * 0.16; tr.connect(tg); tg.connect(g.gain); tr.start(t); tr.stop(e); },
  power(V, t, m, d, v, P) { const e = t + d + 0.25, os = sawStack(V, mtof(m), t, e, 2, 10), pre = V.ctx.createGain(), w = shaper(V, 'hard'), fl = lp(V, P.cut || 2600, 0.9), g = gainEnv(V, t, 0.004, v * 0.07, 0.3, P.mute ? 0.25 : 0.85, d, 0.06); pre.gain.value = 3; for (const o of os) o.connect(pre); pre.connect(w); w.connect(fl); fl.connect(g); g.connect(V.out); },
  skank(V, t, m, d, v) { const e = t + 0.2, o = osc(V, 'square', mtof(m), t, e), fl = lp(V, 900, 1, 'highpass'), g = gainEnv(V, t, 0.002, v * 0.06, 0.04, 0.3, 0.05, 0.03); o.connect(fl); fl.connect(g); g.connect(V.out); },
  steel(V, t, m, d, v, P) { const e = t + 1.2, f = mtof(m), g = V.ctx.createGain(); g.gain.setValueAtTime(v * 0.2, t); g.gain.setTargetAtTime(0, t + 0.005, 0.22); [[1, 1], [2, 0.5], [3.01, 0.22], [4.2, 0.08]].forEach(([h, a]) => { const o = osc(V, 'sine', f * h, t, e), og = V.ctx.createGain(); og.gain.setValueAtTime(a, t); og.gain.setTargetAtTime(0, t, 0.3 / h); o.frequency.setValueAtTime(f * h * 1.012, t); o.frequency.exponentialRampToValueAtTime(f * h, t + 0.04); o.connect(og); og.connect(g); }); g.connect(V.out); },
  marimba(V, t, m, d, v) { const e = t + 0.8, f = mtof(m), g = V.ctx.createGain(); g.gain.setValueAtTime(v * 0.28, t); g.gain.setTargetAtTime(0, t + 0.003, 0.11); const o = osc(V, 'sine', f, t, e), o2 = osc(V, 'sine', f * 3.93, t, e), g2 = V.ctx.createGain(); g2.gain.setValueAtTime(0.3, t); g2.gain.setTargetAtTime(0, t, 0.012); o.connect(g); o2.connect(g2); g2.connect(g); g.connect(V.out); },
  pluck(V, t, m, d, v, P) { const e = t + 1.0, o = osc(V, 'sawtooth', mtof(m), t, e, -5), o2 = osc(V, 'sawtooth', mtof(m), t, e, 5), fl = lp(V, 500, 1.5), g = V.ctx.createGain(); g.gain.setValueAtTime(v * 0.13, t); g.gain.setTargetAtTime(0, t + 0.002, P.dec || 0.16); fl.frequency.setValueAtTime(P.cut || 5000, t); fl.frequency.setTargetAtTime(450, t, 0.07); o.connect(fl); o2.connect(fl); fl.connect(g); g.connect(V.out); },
  harp(V, t, m, d, v) { const e = t + 1.6, f = mtof(m), o = osc(V, 'triangle', f, t, e), o2 = osc(V, 'sine', f * 2, t, e), g = V.ctx.createGain(), g2 = V.ctx.createGain(); g.gain.setValueAtTime(v * 0.22, t); g.gain.setTargetAtTime(0, t + 0.002, 0.35); g2.gain.setValueAtTime(0.3, t); g2.gain.setTargetAtTime(0, t, 0.05); o.connect(g); o2.connect(g2); g2.connect(g); g.connect(V.out); },
  clav(V, t, m, d, v) { const e = t + 0.4, o = osc(V, 'p25', mtof(m), t, e), fl = lp(V, 1400, 3, 'bandpass'), g = V.ctx.createGain(); g.gain.setValueAtTime(v * 0.25, t); g.gain.setTargetAtTime(0, t + 0.002, 0.06); o.connect(fl); fl.connect(g); g.connect(V.out); },
  harpsi(V, t, m, d, v) { const e = t + 1, f = mtof(m), o = osc(V, 'sawtooth', f, t, e), o2 = osc(V, 'square', f * 2, t, e), fl = lp(V, 700, 0.7, 'highpass'), g = V.ctx.createGain(); g.gain.setValueAtTime(v * 0.06, t); g.gain.setTargetAtTime(0, t + 0.002, 0.25); o.connect(fl); o2.connect(fl); fl.connect(g); g.connect(V.out); },
  bell(V, t, m, d, v) { const e = t + 2.2, f = mtof(m), c = osc(V, 'sine', f, t, e), mo = osc(V, 'sine', f * 3.5, t, e), mg = V.ctx.createGain(), g = V.ctx.createGain(); mg.gain.setValueAtTime(f * 1.6, t); mg.gain.setTargetAtTime(0, t, 0.4); mo.connect(mg); mg.connect(c.frequency); g.gain.setValueAtTime(v * 0.12, t); g.gain.setTargetAtTime(0, t + 0.002, 0.5); c.connect(g); g.connect(V.out); },
  glock(V, t, m, d, v) { const e = t + 1.4, f = mtof(m), g = V.ctx.createGain(); g.gain.setValueAtTime(v * 0.16, t); g.gain.setTargetAtTime(0, t + 0.002, 0.3); const o = osc(V, 'sine', f, t, e), o2 = osc(V, 'sine', f * 2.76, t, e), g2 = V.ctx.createGain(); g2.gain.setValueAtTime(0.35, t); g2.gain.setTargetAtTime(0, t, 0.05); o.connect(g); o2.connect(g2); g2.connect(g); g.connect(V.out); },
  keys(V, t, m, d, v) { const e = t + 1.6, f = mtof(m), g = V.ctx.createGain(), fl = lp(V, 2400); g.gain.setValueAtTime(v * 0.14, t); g.gain.setTargetAtTime(0, t + 0.003, 0.45); [[1, 1], [2, 0.4], [3, 0.15]].forEach(([h, a]) => { const o = osc(V, h === 1 ? 'triangle' : 'sine', f * h, t, e), og = V.ctx.createGain(); og.gain.value = a; o.connect(og); og.connect(fl); }); fl.connect(g); g.connect(V.out); },
  chip(V, t, m, d, v, P) { const e = t + d + 0.1, o = osc(V, P.duty || 'p25', mtof(m), t, e), g = gainEnv(V, t, 0.002, v * 0.075, 0.1, 0.65, d * 0.9, 0.02); if (P.vib) vib(V, o, t, e, 18, 6, 0.12); o.connect(g); g.connect(V.out); },

  // ---- leads
  lead(V, t, m, d, v, P) { const e = t + d + 0.3, os = [osc(V, 'square', mtof(m), t, e, -6), osc(V, 'sawtooth', mtof(m), t, e, 6)], fl = lp(V, P.cut || 3200, 1.2), g = gainEnv(V, t, 0.008, v * 0.07, 0.2, 0.8, d, 0.08); vib(V, os, t, e, 14, 5.6, 0.2); for (const o of os) o.connect(fl); fl.connect(g); g.connect(V.out); },
  supersaw(V, t, m, d, v, P) { const e = t + d + 0.4, os = sawStack(V, mtof(m), t, e, 5, 22), fl = lp(V, P.cut || 5000, 0.7), g = gainEnv(V, t, 0.01, v * 0.045, 0.3, 0.85, d, 0.12); for (const o of os) o.connect(fl); fl.connect(g); g.connect(V.out); },
  flute(V, t, m, d, v, P) { const e = t + d + 0.3, f = mtof(m), o = osc(V, 'sine', f, t, e), o2 = osc(V, 'triangle', f * 2, t, e), g = gainEnv(V, t, 0.05, v * 0.2, 0.2, 0.85, d, 0.1), g2 = V.ctx.createGain(); g2.gain.value = 0.12; vib(V, [o, o2], t, e, 16, 5, 0.22); o.connect(g); o2.connect(g2); g2.connect(g); g.connect(V.out); noiseHit(V, t, v * 0.04, { type: 'bandpass', f: f * 2, q: 2, dec: 0.05, a: 0.02 }); },
  whistle(V, t, m, d, v, P) { const e = t + d + 0.3, o = osc(V, 'sine', mtof(m), t, e), g = gainEnv(V, t, 0.02, v * 0.17, 0.2, 0.9, d, 0.06); o.frequency.setValueAtTime(mtof(m - 1), t); o.frequency.exponentialRampToValueAtTime(mtof(m), t + 0.04); vib(V, o, t, e, 20, 6, 0.15); o.connect(g); g.connect(V.out); },
  brass(V, t, m, d, v, P) { const e = t + d + 0.3, os = sawStack(V, mtof(m), t, e, 2, 8), fl = lp(V, 500, 1), g = gainEnv(V, t, 0.03, v * 0.1, 0.3, 0.85, d, 0.09); fl.frequency.setValueAtTime(500, t); fl.frequency.linearRampToValueAtTime(P.cut || 2800, t + 0.07); fl.frequency.setTargetAtTime((P.cut || 2800) * 0.6, t + 0.07, 0.2); vib(V, os, t, e, 10, 5.4, 0.3); for (const o of os) o.connect(fl); fl.connect(g); g.connect(V.out); },
  guitar(V, t, m, d, v, P) { const e = t + d + 0.3, f = mtof(m), os = sawStack(V, f, t, e, 2, 8), pre = V.ctx.createGain(), w = shaper(V, 'hard'), fl = lp(V, P.cut || 3000, 1.1), g = gainEnv(V, t, 0.004, v * 0.065, 0.3, 0.8, d, 0.08); for (const o of os) { o.frequency.setValueAtTime(f * 0.97, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05); } pre.gain.value = 4; vib(V, os, t, e, 22, 5.8, 0.25); for (const o of os) o.connect(pre); pre.connect(w); w.connect(fl); fl.connect(g); g.connect(V.out); },
  talk(V, t, m, d, v, P) { const e = t + d + 0.3, o = osc(V, 'sawtooth', mtof(m), t, e), f1 = lp(V, 500, 6, 'bandpass'), f2 = lp(V, 1500, 6, 'bandpass'), g = gainEnv(V, t, 0.01, v * 0.45, 0.2, 0.85, d, 0.08); f1.frequency.setValueAtTime(350, t); f1.frequency.linearRampToValueAtTime(750, t + Math.min(d, 0.25)); f2.frequency.setValueAtTime(900, t); f2.frequency.linearRampToValueAtTime(1300, t + Math.min(d, 0.25)); vib(V, o, t, e, 12, 5.5, 0.2); o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g); g.connect(V.out); },
  choir(V, t, m, d, v, P) { const e = t + d + 1, os = sawStack(V, mtof(m), t, e, 3, 10), f1 = lp(V, 700, 5, 'bandpass'), f2 = lp(V, 1150, 5, 'bandpass'), g = gainEnv(V, t, 0.25, v * 0.2, 0.4, 0.9, d, 0.6); vib(V, os, t, e, 10, 5, 0.3); for (const o of os) { o.connect(f1); o.connect(f2); } f1.connect(g); f2.connect(g); g.connect(V.out); },
};
export const VOICES = Object.keys(INSTR).concat(Object.keys(DRUMS));
// Mix trims per instrument, balanced from offline renders (bass and kick sit under the lead).
const LEVEL = {
  sub: 0.42, '808': 0.5, glock: 1.3, keys: 1.4, perc: 1.4, conga: 1.2, reese: 0.42, wobble: 0.38, slap: 0.62, pluckbass: 0.6, tuba: 0.65, upright: 0.85, chipbass: 0.45, acid: 0.85,
  boom: 0.38, kick: 0.9, stomp: 0.85,
  lead: 2.6, supersaw: 2.6, flute: 1.2, brass: 1.9, guitar: 2.0, talk: 1.5, whistle: 2.0, bell: 1.4, chip: 5, steel: 1.3,
  hat: 2, ohat: 1.6, shaker: 1.6, ride: 1.5, snare: 1.4, clap: 2.4, rim: 1.5, cowbell: 1.3, snap: 3.2, woodblock: 1.2, chipnoise: 1.5, chipkick: 2.5,
  stab: 1.3, power: 1.6, skank: 2.4, clav: 3.0, harpsi: 2.0, strings: 1.3, choir: 1.2, organ: 1.2,
};

// ---------------------------------------------------------------- composition helpers
const deg2semi = (scale, d) => scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
function pick(p, energy) {
  if (p == null) return null;
  if (typeof p === 'string') return p;
  let best = null, bk = -1;
  for (const k in p) if (+k <= energy && +k > bk) { bk = +k; best = p[k]; }
  return best;
}
function chordOf(prog, bar) { const c = prog[bar % prog.length]; return typeof c === 'number' ? { d: c } : c; }

// Melody generator: writes an 8-bar phrase shape (A A' B A'') from a seed, fitted to the chords.
function genMelody(song, sectionKey, prog, bars) {
  const L = song.lead || {}, rand = rng(hash(song.id + ':' + sectionKey) ^ (L.seed || 0));
  const dens = L.density ?? 0.5, sync = L.sync ?? 0.3, lo = L.lo ?? -1, hi = L.hi ?? 11, maxLen = L.maxLen ?? 6;
  const S = song._scale, ctones = (bar) => { const c = chordOf(prog, bar).d; return [0, 2, 4].map((k) => (((c + k) % 7) + 7) % 7); };
  const snap = (d, bar) => { const ct = ctones(bar); let best = d, bd = 99; for (let o = -9; o <= 9; o++) { const x = d + o; if (ct.includes(((x % 7) + 7) % 7) && Math.abs(o) < bd) { bd = Math.abs(o); best = x; } } return best; };
  const rhythm = (busy) => {
    const on = [];
    for (let p = 0; p < 30; p++) {
      let pr = p % 8 === 0 ? 0.85 : p % 4 === 0 ? 0.35 + dens * 0.4 : p % 2 === 0 ? 0.12 + dens * 0.45 : sync * dens * 0.55;
      pr *= busy; if (p >= 26 && p % 4) pr *= 0.2;
      if (rand() < pr) on.push(p);
    }
    if (!on.length || on[0] > 4) on.unshift(rand() < 0.5 ? 0 : 2);
    return on;
  };
  const contour = (n) => { const c = []; for (let i = 0; i < n; i++) { const r = rand(); c.push(r < 0.3 ? 1 : r < 0.55 ? -1 : r < 0.68 ? 2 : r < 0.8 ? -2 : r < 0.88 ? 0 : r < 0.94 ? 3 : -3); } return c; };
  const realize = (on, con, bar0, start, cadence) => {
    const notes = []; let d = snap(start, bar0);
    on.forEach((p, i) => {
      const bar = bar0 + (p >> 4);
      if (i > 0) d += con[i];
      if (d > hi) d -= 2 + (rand() * 2 | 0); if (d < lo) d += 2 + (rand() * 2 | 0);
      if (p % 8 === 0 || (p % 4 === 0 && rand() < 0.5)) d = snap(d, bar);
      const next = on[i + 1] ?? 32;
      let len = Math.min(next - p, maxLen);
      if (L.stacc && len > 1 && rand() < L.stacc) len = Math.max(1, len >> 1);
      notes.push({ s: bar0 * 16 + p, len, d });
    });
    if (cadence && notes.length) { const n = notes[notes.length - 1]; n.d = snap(cadence === 'home' ? Math.round(n.d / 7) * 7 : n.d, bar0 + 1); n.len = Math.max(n.len, Math.min(8, 32 - (n.s - bar0 * 16))); }
    return notes;
  };
  const rA = rhythm(1), cA = contour(rA.length), rB = rhythm(1.25), cB = contour(rB.length);
  const base = L.start ?? 4, out = [];
  for (let b = 0; b < bars; b += 8) {
    const left = bars - b;
    out.push(...realize(rA, cA, b, base, left <= 2 ? 'home' : null));
    if (left > 2) { const cA2 = cA.slice(); for (let i = Math.max(1, cA2.length - 2); i < cA2.length; i++) cA2[i] = -cA2[i]; out.push(...realize(rA, cA2, b + 2, base, left <= 4 ? 'home' : 'open')); }
    if (left > 4) out.push(...realize(rB, cB, b + 4, base + 2, null));
    if (left > 6) out.push(...realize(rA.filter((p) => p < 16).concat(rA.filter((p) => p >= 16 && p < 24)), cA, b + 6, base, 'home'));
  }
  return out.filter((n) => n.s < bars * 16);
}

function compile(song) {
  if (song._c) return song._c;
  song._scale = SCALES[song.scale] || song.scale || SCALES.minor;
  const form = song.form.map(([key, bars, e]) => ({ key, bars, e, prog: song.prog[key] || song.prog[Object.keys(song.prog)[0]] }));
  const melodies = {};
  for (const f of form) if (!melodies[f.key + f.bars]) melodies[f.key + f.bars] = genMelody(song, f.key, f.prog, f.bars);
  song._c = { form, melodies };
  return song._c;
}

// ---------------------------------------------------------------- engine
export function createMusic(ctx, dest, { volume = 1 } = {}) {
  const r = res(ctx);
  const TRIM = 0.6; // engine renders around -14 dB RMS after this
  const out = ctx.createGain(); out.gain.value = volume * TRIM;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.15;
  out.connect(comp); comp.connect(dest);

  let cur = null, timer = null, rate = 1, boost = 0, pendingCrash = false;
  const LOOK = 0.22;

  function buildBus(song) {
    const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(out);
    const verb = ctx.createConvolver(); verb.buffer = r.ir; const vg = ctx.createGain(); vg.gain.value = song.verb ?? 0.35; verb.connect(vg); vg.connect(bus);
    const dl = ctx.createDelay(1.5), fb = ctx.createGain(), dlf = lp({ ctx }, 2600), dg = ctx.createGain();
    fb.gain.value = 0.32; dg.gain.value = 0.5; dl.connect(dlf); dlf.connect(fb); fb.connect(dl); dlf.connect(dg); dg.connect(bus);
    const duck = ctx.createGain(); duck.connect(bus);
    const tracks = song.tracks.map((T) => {
      const g = ctx.createGain(); g.gain.value = (T.vol ?? 1) * (LEVEL[T.d || T.b || T.c || T.a || T.m] ?? 1);
      const dst = T.duck ? duck : bus;
      if (T.pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = T.pan; g.connect(p); p.connect(dst); } else g.connect(dst);
      if (T.verb) { const s = ctx.createGain(); s.gain.value = T.verb; g.connect(s); s.connect(verb); }
      if (T.delay) { const s = ctx.createGain(); s.gain.value = T.delay; g.connect(s); s.connect(dl); }
      return { T, g };
    });
    return { bus, dl, duck, tracks, verb };
  }

  function play(song, { fade = 0.8 } = {}) {
    if (!song) return;
    if (cur && cur.song === song) return;
    const now = ctx.currentTime;
    stop(Math.min(fade, 0.6));
    const c = compile(song);
    const B = buildBus(song);
    B.bus.gain.setValueAtTime(0, now); B.bus.gain.linearRampToValueAtTime(1, now + fade);
    cur = { song, c, B, step: 0, bar: 0, sec: 0, secBar: 0, nextT: now + 0.08, lastE: -1 };
    boost = 0; rate = 1;
    timer = setInterval(pump, 30);
    pump();
  }
  function stop(fade = 0.6) {
    if (timer) clearInterval(timer); timer = null;
    if (!cur) return;
    const old = cur.B.bus, now = ctx.currentTime;
    old.gain.cancelScheduledValues(now); old.gain.setValueAtTime(old.gain.value, now); old.gain.linearRampToValueAtTime(0, now + fade);
    setTimeout(() => { try { old.disconnect(); } catch (e) { /* gone */ } }, (fade + 2.5) * 1000);
    cur = null; rate = 1; boost = 0;
  }
  function setRate(rr) {
    const nb = rr >= 1.18 ? 2 : rr > 1.04 ? 1 : 0;
    if (nb > boost) pendingCrash = true;
    rate = rr; boost = nb;
  }

  function energyOf(sec) { return boost ? Math.min(4, Math.max(sec.e, 2) + boost) : sec.e; }

  function pump(until) {
    if (!cur) return;
    const horizon = until ?? ctx.currentTime + LOOK;
    // fell behind (tab hidden, slow frame): skip ahead instead of spraying stale notes
    if (until == null && cur.nextT < ctx.currentTime - 0.1) cur.nextT = ctx.currentTime + 0.05;
    while (cur.nextT < horizon) scheduleStep();
  }

  function scheduleStep() {
    const C = cur, song = C.song, S = song._scale, form = C.c.form;
    const sec = form[C.sec], s16 = C.step % 16, barIn = C.secBar;
    const bpm = song.bpm * rate, spb = 60 / bpm / 4, beat = spb * 4;
    const swing = (s16 % 2 === 1) ? (song.swing || 0) * spb : 0;
    const t = C.nextT + swing;
    const V = { ctx, r, out: null, bps: bpm / 60 };
    const E = energyOf(sec);
    const ch = chordOf(sec.prog, barIn), deg = ch.d;
    const key = song.key;
    const triad = [0, 2, 4].map((k) => deg2semi(S, deg + k));
    const seventh = deg2semi(S, deg + 6);
    if (s16 === 0) C.B.dl.delayTime.setValueAtTime(Math.min(1.4, beat * (song.delayBeats ?? 0.75)), t);

    // section starts: crash; final-stretch kick-in
    if (s16 === 0 && ((barIn === 0 && E >= 3 && C.lastE >= 0) || pendingCrash)) { V.out = C.B.bus; DRUMS.crash(V, t, 0.9, {}); pendingCrash = false; }
    // fill + riser into a bigger section
    const lastBar = barIn === sec.bars - 1, nextSec = form[C.sec + 1] || form[song.loopFrom ?? 0];
    const nextE = energyOf(nextSec);
    const doFill = lastBar && song.fill && E >= 1 && (nextE > E || (C.bar % 8 === 7 && E >= 2));
    if (lastBar && s16 === 0 && nextE >= 3 && nextE > E) riser(t, beat * 4);

    for (const { T, g } of C.B.tracks) {
      if (T.e != null && E < T.e) continue;
      if (T.max != null && E > T.max) continue;
      if (T.in && !T.in.includes(sec.key)) continue;
      V.out = g;
      const p = T.d || T.b || T.c || T.a ? pick(T.p, E) : null;
      if (T.d) {
        if (doFill && s16 >= 12 && T.fill !== false && T.d === song.fill) { DRUMS[T.d](V, t, 0.5 + (s16 - 12) * 0.15, T); continue; }
        if (doFill && s16 >= 12 && (T.d === 'kick' || T.d === 'hat') && T.keep !== true) continue;
        if (!p) continue;
        const ch2 = p[C.step % p.length];
        // hi-hat rolls: r = two hits, t = three, q = four inside one 16th
        const roll = ch2 === 'r' ? 2 : ch2 === 't' ? 3 : ch2 === 'q' ? 4 : 0;
        if (roll) { for (let k = 0; k < roll; k++) DRUMS[T.d](V, t + k * spb / roll, 0.55 + 0.25 * (k / roll), T); continue; }
        const v = velOf(ch2);
        if (v) {
          DRUMS[T.d](V, t + hum(), v * (0.92 + Math.random() * 0.12), T);
          if (T.d === 'kick' || T.d === 'boom' || T.d === 'stomp') duckAt(t, beat);
        }
      } else if (T.b || T.a) {
        if (!p) continue;
        const i = C.step % p.length, c = p[i];
        if (c === '.' || c === '_') continue;
        let len = 1; while (len < 16 && p[(i + len) % p.length] === '_') len++;
        if (len === 1 && T.gate) len = T.gate;
        let m;
        const base = key + 12 * (T.oct ?? (T.b ? -2 : 1));
        if (c === 'a') { const nb = chordOf(sec.prog, barIn + 1).d; m = base + deg2semi(S, nb) - 1; }
        else if (c === 's') m = base + seventh;
        else if (c === 'f') m = base + triad[2] - 12;
        else if (c === 'o') m = base + triad[0] + 12;
        else { const k = +c; if (Number.isNaN(k)) continue; const tones = T.seventh ? [...triad, seventh] : triad; m = base + tones[k % tones.length] + 12 * Math.floor(k / tones.length); }
        if (T.b) { while (m > key + 12 * (T.oct ?? -2) + 14) m -= 12; while (m < (T.low ?? 28)) m += 12; }
        T._glideFrom = T.glide && T._lastEnd != null && t - T._lastEnd < spb * 0.6 && T._lastM !== m ? T._lastM : null;
        INSTR[T.b || T.a](V, t + hum(), m, len * spb * (T.legato ?? 0.92), (T.v ?? 0.9) * (0.9 + Math.random() * 0.15), T);
        T._lastM = m; T._lastEnd = t + len * spb;
      } else if (T.c) {
        if (!p) continue;
        const i = C.step % p.length, c = p[i];
        if (c === '.' || c === '_') continue;
        let len = 1; while (len < 32 && p[(i + len) % p.length] === '_') len++;
        const v = velOf(c) || 0.8;
        for (const m of voicing(key, S, deg, T)) INSTR[T.c](V, t + hum(), m, len * spb * 0.95, v * (T.v ?? 1), T);
      } else if (T.m) {
        const mel = C.c.melodies[sec.key + sec.bars];
        const at = barIn * 16 + s16;
        for (const n of mel) if (n.s === at) {
          const m = key + 12 * (T.oct ?? 1) + deg2semi(S, n.d);
          INSTR[T.m](V, t + hum(), m, n.len * spb * (T.legato ?? 0.9), (T.v ?? 0.9) * (0.85 + Math.random() * 0.2), T);
          if (T.harm) INSTR[T.m](V, t + hum(), key + 12 * (T.oct ?? 1) + deg2semi(S, n.d - 2), n.len * spb * 0.9, (T.v ?? 0.9) * 0.6, T);
        }
      }
    }

    C.lastE = E;
    C.step++; C.nextT += spb;
    if (C.step % 16 === 0) {
      C.bar++; C.secBar++;
      if (C.secBar >= sec.bars) { C.secBar = 0; C.sec++; if (C.sec >= form.length) C.sec = song.loopFrom ?? 0; }
    }
  }

  function hum() { return (Math.random() - 0.5) * 0.006; }
  function velOf(c) { return c === 'X' ? 1 : c === 'x' ? 0.78 : c === 'o' ? 0.5 : c === '-' ? 0.28 : 0; }
  function duckAt(t, beat) {
    const g = cur.B.duck.gain; g.cancelScheduledValues(t); g.setValueAtTime(0.35, t); g.linearRampToValueAtTime(1, t + beat * 0.45);
  }
  function riser(t, dur) {
    const V = { ctx, r, out: cur.B.bus };
    const s = noiseSrc(V, t, t + dur + 0.1), b = lp(V, 400, 3, 'bandpass'), g = ctx.createGain();
    b.frequency.setValueAtTime(300, t); b.frequency.exponentialRampToValueAtTime(7000, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + dur * 0.95); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(b); b.connect(g); g.connect(cur.B.bus);
  }
  function voicing(key, S, deg, T) {
    let ds = T.voicing === 'power' ? [0, 4, 7] : T.voicing === 'seventh' ? [0, 2, 4, 6] : T.voicing === 'sus' ? [0, 3, 4] : T.voicing === 'add9' ? [0, 2, 4, 8] : [0, 2, 4];
    const center = key + 12 * (T.oct ?? 0) + (T.center ?? 5);
    return ds.map((k) => { let m = key + 12 * (T.oct ?? 0) + deg2semi(S, deg + k); if (T.voicing === 'power') return m; while (m > center + 6) m -= 12; while (m < center - 6) m += 12; return m; });
  }

  return {
    play, stop, setRate,
    get song() { return cur?.song || null; },
    get rate() { return rate; },
    get boost() { return boost; },
    get position() { return cur ? { bar: cur.bar, section: cur.c.form[cur.sec].key, energy: energyOf(cur.c.form[cur.sec]) } : null; },
    setVolume(v) { out.gain.value = v * TRIM; },
    // offline rendering (jukebox tests): schedule everything up to time t now
    renderUntil(t) { if (timer) { clearInterval(timer); timer = null; } pump(t); },
  };
}
