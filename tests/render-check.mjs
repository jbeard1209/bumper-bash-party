// Render check for Turbo Goal: starts a local match, plays a few seconds, then reads the HDR
// frame buffer back and fails if it holds NaN/Inf pixels or the picture is (nearly) all black.
// A single NaN pixel used to be smeared over the whole screen by bloom on Macs (black match
// screen), so this runs in WebKit (Safari's engine) and Chromium on every push.
//   node tests/render-check.mjs [webkit|chromium ...]   (serves the repo root itself)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.ttf': 'font/ttf', '.txt': 'text/plain', '.hdr': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;

const engines = process.argv.slice(2).length ? process.argv.slice(2) : ['webkit', 'chromium'];
let failed = false;
for (const name of engines) {
  const browser = await pw[name].launch(name === 'chromium' ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/turbo-goal/index.html?dev`);
  await page.waitForFunction(() => window.__tg && window.__tg.view, null, { timeout: 30000 });
  const result = await page.evaluate(async () => {
    const tg = window.__tg;
    await tg.startLocal();
    for (let i = 0; i < 100 && !(tg.S && tg.S.game); i++) await new Promise((r) => setTimeout(r, 100));
    tg.S.introT = 0.01;
    tg.manual(true);
    const v = tg.view, R = v.renderer, C = v.composer;
    const W = Math.floor(C.readBuffer.width), H = Math.floor(C.readBuffer.height);
    const px = new Uint16Array(W * H * 4);
    const out = [];
    // several moments: kickoff countdown, early play, later play (camera sees different things)
    for (const steps of [60, 300, 600]) {
      tg.run(steps);
      v.mvp.render(R, C.writeBuffer, C.readBuffer); // the scene in HDR, before bloom
      R.readRenderTargetPixels(C.readBuffer, 0, 0, W, H, px);
      let bad = 0, dark = 0;
      for (let i = 0; i < px.length; i += 4) {
        const hs = [px[i], px[i + 1], px[i + 2]];
        if (hs.some((h) => ((h >> 10) & 31) === 31)) bad++;
        else if (hs.every((h) => (h & 0x7fff) < 0x1c00)) dark++; // every channel below 1/256
      }
      out.push({ steps, phase: tg.S.game.phase, nanOrInf: bad, darkShare: +(dark / (W * H)).toFixed(3) });
    }
    // lint: pow(x, y) is undefined for x < 0 and gives NaN on Apple GPUs, and MSAA edge samples
    // push interpolated values slightly out of range, so every pow() in a custom shader must
    // clamp, max or abs its first argument
    const unsafe = [];
    v.scene.traverse((o) => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) {
        if (!m.isShaderMaterial) continue;
        const src = (m.fragmentShader || '') + (m.vertexShader || '');
        for (const hit of src.matchAll(/pow\(\s*([^,]*),/g)) if (!/^(clamp|max|abs)\s*\(/.test(hit[1].trim())) unsafe.push(hit[0]);
      }
    });
    return { frames: out, unsafePow: [...new Set(unsafe)] };
  });
  const bad = result.frames.filter((r) => r.nanOrInf > 0 || r.darkShare > 0.9);
  console.log(name, JSON.stringify(result), errors.length ? 'page errors: ' + errors.join(' | ') : '');
  if (bad.length) { failed = true; console.error(`FAIL ${name}: NaN/Inf pixels or a black frame in Turbo Goal`); }
  if (result.unsafePow.length) { failed = true; console.error(`FAIL ${name}: unclamped pow() in a shader: ${result.unsafePow.join('  ')}`); }
  if (errors.length) { failed = true; console.error(`FAIL ${name}: page errors`); }
  // Throwdown: a CPU fight with takedowns and the ground game, rendered through the bloom chain
  {
    const pg = await browser.newPage({ viewport: { width: 960, height: 540 } });
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${base}/throwdown/index.html?dev`);
    await pg.waitForFunction(() => window.__td && window.__td.app, null, { timeout: 60000 });
    const res = await pg.evaluate(async () => {
      const T = window.__td; document.getElementById('fe-boot')?.remove();
      await T.GO.setup({ dataset: { kind: 'cpu' } }); T.ACT.go();
      const out = [];
      for (const n of [200, 600, 1200]) {
        T.step(n - T.app.fight.tick > 0 ? n - T.app.fight.tick : 1);
        const R = T.R, C = R.composer;
        R.updateCamera(T.app.fight.f, 0.016, 'fight'); C.render();
        const rt = C.readBuffer, W = Math.floor(rt.width), H = Math.floor(rt.height);
        const px = new Uint16Array(W * H * 4); R.r.readRenderTargetPixels(rt, 0, 0, W, H, px);
        let bad = 0, dark = 0;
        for (let i = 0; i < px.length; i += 4) {
          const hs = [px[i], px[i + 1], px[i + 2]];
          if (hs.some((h) => ((h >> 10) & 31) === 31)) bad++;
          else if (hs.every((h) => (h & 0x7fff) < 0x1c00)) dark++;
        }
        out.push({ tick: T.app.fight.tick, nanOrInf: bad, darkShare: +(dark / (W * H)).toFixed(3) });
      }
      return out;
    }).catch((e) => ({ error: e.message }));
    console.log(name, 'throwdown', JSON.stringify(res), errs.length ? 'page errors: ' + errs.join(' | ') : '');
    if (res.error || errs.length || res.some((r) => r.nanOrInf > 0 || r.darkShare > 0.9)) { failed = true; console.error(`FAIL ${name}: Throwdown render check`); }
    await pg.close();
  }
  // Side Kick (turbo-goal/side/): a 2v2 bot match on the side-on stadium, plus goal effects
  {
    const pg = await browser.newPage({ viewport: { width: 960, height: 540 } });
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${base}/turbo-goal/side/index.html?dev`);
    await pg.waitForFunction(() => window.__sk && window.__sk.view, null, { timeout: 60000 });
    const res = await pg.evaluate(async () => {
      const K = window.__sk; document.getElementById('fe-boot')?.remove();
      K.startMatch('watch', { size: 2 });
      const out = [];
      for (const secs of [1, 5, 9]) {
        while (K.S.game.time < secs) K.S.game.update(1 / 60, (g) => K.S.bots.forEach((b, i) => b && g.setInput(i, b.think(1 / 120))));
        if (secs === 5) K.view.goal(20, 8, 0);
        const st = { cars: K.S.game.cars.map((c) => ({ ...c, x: c.x, y: c.y })), ball: { x: K.S.game.ball.x, y: K.S.game.ball.y, vx: 0, vy: 0, ang: 0, team: 0 } };
        K.view.render(0.016, st);
        const gl = K.view.renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
        const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let dark = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 12) dark++;
        out.push({ t: secs, darkShare: +(dark / (W * H)).toFixed(3) });
      }
      return out;
    }).catch((e) => ({ error: e.message }));
    console.log(name, 'side-kick', JSON.stringify(res), errs.length ? 'page errors: ' + errs.join(' | ') : '');
    if (res.error || errs.length || res.some((r) => r.darkShare > 0.9)) { failed = true; console.error(`FAIL ${name}: Side Kick render check`); }
    await pg.close();
  }
  await browser.close();
}
server.close();
process.exit(failed ? 1 : 0);
