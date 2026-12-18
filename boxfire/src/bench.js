// Frame-time benchmark for real hardware: open Boxfire with ?bench (add &dev while it's locked).
// Your soldier plays on autopilot in a 10-player match while graphics features are turned off one
// at a time; each step is timed and a table is shown to screenshot. Finds what Safari struggles with.
import { newBrain } from './bots.js';

export async function runBench({ S, R, act }) {
  window.__bench = true; // pauses auto-resolution and auto-pause so the numbers are comparable
  const r = R.r;
  const ui = document.createElement('div');
  ui.style.cssText = 'position:fixed;left:12px;top:12px;z-index:99999;background:rgba(8,10,14,.92);color:#fff;font:600 14px/1.45 ui-monospace,Menlo,monospace;padding:14px 18px;border-radius:12px;max-width:94vw;white-space:pre;pointer-events:none';
  document.body.appendChild(ui);
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  for (let i = 0; i < 300 && document.getElementById('fe-boot'); i++) await wait(100);
  Object.assign(S.setup, { mode: 'frenzy', map: 'canopy', bots: 9, difficulty: 'normal' });
  act('start');
  // autopilot: the local soldier is driven by the bot brain, the camera follows its aim
  const drive = () => {
    const g = S.game, me = g && g.byId(S.myId);
    if (me) {
      if (me.kind !== 'bot') { me.kind = 'bot'; me.brain = newBrain('normal'); }
      S.paused = false; S.cam.yaw = me.yaw; S.cam.pitch = me.pitch || 0;
    }
    if (g) g.timeLimit = 1e9, g.goal = 1e9;
    if (window.__bench) requestAnimationFrame(drive);
  };
  requestAnimationFrame(drive);
  const measure = (ms) => new Promise((res) => {
    const d = []; let last = 0; const end = performance.now() + ms;
    const f = (t) => { if (last) d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else res(d); };
    requestAnimationFrame(f);
  });
  const stat = (d) => {
    const s = [...d].sort((a, b) => a - b), avg = d.reduce((a, b) => a + b, 0) / d.length;
    return { fps: 1000 / avg, med: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)], hitch: d.filter((x) => x > 50).length };
  };
  const base = r.getPixelRatio();
  const steps = [
    ['As shipped', () => {}],
    ['Glow off', () => { if (R.bloom) R.bloom.enabled = false; }],
    ['No post-processing', () => { R.composer = null; }],
    ['+ shadows frozen', () => { Object.defineProperty(r.shadowMap, 'needsUpdate', { get: () => false, set() {}, configurable: true }); }],
    ['+ gun in hand hidden', () => { R.vmScene.visible = false; }],
    ['+ soldiers hidden', () => { R.scene.traverse((o) => { if (o.isSkinnedMesh) o.layers.set(1); }); }],
    ['+ 1x resolution', () => { r.setPixelRatio(1); R.resize(); }],
  ];
  const rows = [];
  const head = () => `Boxfire benchmark · ${innerWidth}x${innerHeight} · screen ${devicePixelRatio}x · start res ${base.toFixed(2)}x · quality ${R.quality}\n` +
    `${navigator.userAgent.match(/(Version\/[\d.]+ )?(Safari|Chrome|Firefox)\/[\d.]+/)?.[0] || ''}\n\n` +
    'step                    fps   median  worst 5%  hitches\n';
  const row = (n, s) => `${n.padEnd(22)} ${s.fps.toFixed(0).padStart(4)}  ${s.med.toFixed(1).padStart(6)}  ${s.p95.toFixed(1).padStart(8)}  ${String(s.hitch).padStart(7)}`;
  ui.textContent = head() + 'warming up…';
  await wait(6000);
  for (const [name, apply] of steps) {
    apply();
    ui.textContent = head() + rows.join('\n') + `\n${name}: measuring…`;
    await wait(1000);
    rows.push(row(name, stat(await measure(6000))));
  }
  ui.textContent = head() + rows.join('\n') + '\n\nDone. Please send a screenshot of this box.';
}
