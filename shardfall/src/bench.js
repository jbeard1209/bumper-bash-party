// Frame-time benchmark for real hardware: open the game with ?bench (add &dev while it's locked).
// It runs a 10-robot match on autopilot and turns graphics features off one at a time, timing
// each step, then shows a table to screenshot. "stutter" = frames where the game advanced 0 or 2
// steps instead of 1 (looks like a hitch even at 60 fps). Used to find what Safari on a Mac struggles with.
export async function runBench(sf) {
  const R = sf.R, S = sf.S, r = R.r;
  window.__bench = true; // pauses the auto-resolution governor so the numbers are comparable
  const ui = document.createElement('div');
  ui.style.cssText = 'position:fixed;left:12px;top:12px;z-index:99999;background:rgba(10,8,30,.92);color:#fff;font:600 15px/1.45 system-ui,sans-serif;padding:14px 18px;border-radius:14px;max-width:92vw;white-space:pre;pointer-events:none';
  document.body.appendChild(ui);
  const css = document.createElement('style'); css.textContent = '#brief,#screen{display:none!important}'; document.head.appendChild(css);
  S.settings.mode = 'shards'; S.settings.bots = 9; S.settings.level = 'normal'; S.autopilot = true;
  sf.launch();
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  const measure = (ms) => new Promise((res) => {
    const d = []; let last = 0; const end = performance.now() + ms; window.__steps = [];
    const f = (t) => { if (last) d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else { d.uneven = window.__steps.filter((n) => n !== 1).length / Math.max(1, window.__steps.length); res(d); } };
    requestAnimationFrame(f);
  });
  const stat = (d) => {
    const s = [...d].sort((a, b) => a - b), avg = d.reduce((a, b) => a + b, 0) / d.length;
    return { fps: 1000 / avg, avg, p95: s[Math.floor(s.length * 0.95)], slow: d.filter((x) => x > 20).length / d.length, uneven: d.uneven };
  };
  const base = r.getPixelRatio();
  const steps = [
    ['As shipped (glow on)', () => {}],
    ['Glow off', () => { if (R.bloom) R.bloom.enabled = false; }],
    ['No post-processing', () => { R.noPost = true; }],
    ['+ shadows frozen', () => { r.shadowMap.autoUpdate = false; }],
    ['+ name labels hidden', () => { const l = document.getElementById('labels'); if (l) l.style.display = 'none'; }],
    ['+ robots hidden', () => { R.scene.traverse((o) => { if (o.isSkinnedMesh) o.layers.set(1); }); }],
    ['+ 1x resolution', () => { r.setPixelRatio(1); R.resize(); }],
  ];
  const rows = [];
  const head = () => `Bolt Brawl benchmark · ${innerWidth}x${innerHeight} · screen ${devicePixelRatio}x · start res ${base}x\n` +
    `${navigator.userAgent.match(/(Version\/[\d.]+ )?(Safari|Chrome|Firefox)\/[\d.]+/)?.[0] || ''}\n\n` +
    'step                        fps    avg ms  worst 5%  slow frames  stutter\n';
  const row = (n, s) => `${n.padEnd(26)} ${s.fps.toFixed(0).padStart(4)}   ${s.avg.toFixed(1).padStart(6)}   ${s.p95.toFixed(1).padStart(7)}   ${(s.slow * 100).toFixed(0).padStart(6)}%   ${(s.uneven * 100).toFixed(1).padStart(6)}%`;
  ui.textContent = head() + 'warming up…';
  await wait(5000);
  for (const [name, apply] of steps) {
    apply();
    ui.textContent = head() + rows.join('\n') + `\n${name}: measuring…`;
    await wait(1000);
    const s = stat(await measure(6000));
    rows.push(row(name, s));
  }
  ui.textContent = head() + rows.join('\n') + '\n\nDone. Please send a screenshot of this box.';
}
