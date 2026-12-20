// Small synthesized sound effects (no files): right, wrong, flip, tick, combo, win.
let ctx = null, gain = null;
const vol = () => { try { const v = JSON.parse(localStorage.getItem('tbc_settings') || '{}').sfx; return typeof v === 'number' ? v : 0.7; } catch (e) { return 0.7; } };
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); gain = ctx.createGain(); gain.connect(ctx.destination); } catch (e) { ctx = null; }
}
function tone(f, d, type = 'sine', v = 0.18, slide = 0, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g); g.connect(gain); o.start(t); o.stop(t + d + 0.03);
}
export function sfx(name, n = 0) {
  if (!ctx) return;
  gain.gain.value = vol();
  if (!gain.gain.value) return;
  switch (name) {
    case 'right': tone(660, 0.12, 'triangle', 0.16); tone(990, 0.18, 'triangle', 0.14, 0, 0.07); break;
    case 'close': tone(520, 0.14, 'triangle', 0.12); tone(560, 0.16, 'triangle', 0.1, 0, 0.08); break;
    case 'wrong': tone(220, 0.22, 'square', 0.07, 0.7); break;
    case 'flip': tone(900, 0.05, 'sine', 0.08, 1.6); break;
    case 'tick': tone(1200, 0.03, 'square', 0.03); break;
    case 'match': tone(700 + n * 40, 0.1, 'triangle', 0.14); tone(1050 + n * 60, 0.14, 'triangle', 0.12, 0, 0.06); break;
    case 'combo': [0, 4, 7, 12].forEach((s, i) => tone(523 * Math.pow(2, (s + n) / 12), 0.12, 'triangle', 0.1, 0, i * 0.05)); break;
    case 'win': [0, 4, 7, 12, 16].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.25, 'triangle', 0.13, 0, i * 0.09)); break;
    case 'pop': tone(300, 0.08, 'sine', 0.2, 0.3); break;
    case 'tap': tone(600, 0.03, 'sine', 0.05); break;
  }
}
