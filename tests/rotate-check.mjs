// Phone check: turn an iPhone from upright to sideways and back, on the menu and mid-match, the way
// iPhone Safari / the Home Screen app does it: the 'resize' event arrives while innerWidth still
// holds the OLD width, and the real size only shows up a moment later with no new event. Every
// game's 3D / main canvas must still end up covering the whole screen at the right shape (Dec 19:
// Boxfire's view filled only the left part of a sideways iPhone). shared/safety.js part 5 fixes it.
//   node tests/rotate-check.mjs [webkit|chromium ...]   (serves the repo root itself; GAMES=boxfire,crown to pick)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.txt': 'text/plain', '.hdr': 'application/octet-stream' };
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
const base = `http://127.0.0.1:${server.address().port}/`;

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
// [button that opens the setup screen, the setup screen's main button]
const NAV = {
  kart: ['#b-play', '#b-go'], boxfire: ['[data-act=solo]', '[data-act=start]'], 'turbo-goal': ['[data-a=custom]', '[data-a=go]'],
  shardfall: ['#h-play', '#lb-start'], 'wobble-rush': ['[data-go=local]', '[data-go=start]'], crown: ['[data-act=cpu]', '#go'],
  longshot: ['[data-mode=party]', '#go'], popoff: ['[data-act=play]', '[data-act=start],[data-act=go]'], throwdown: ['[data-go=setup][data-kind=cpu]', '[data-a=go]'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UP = [402, 874], SIDE = [874, 402];
// turn the phone; during the turn's resize event innerWidth still reports the old width
async function turn(p, [w, h]) {
  await p.evaluate((old) => {
    window.__staleW = old;
    Object.defineProperty(window, 'innerWidth', { configurable: true, get() { return window.__staleW || document.documentElement.clientWidth; } });
    setTimeout(() => { window.__staleW = 0; }, 250);
  }, await p.evaluate(() => innerWidth));
  await p.setViewportSize({ width: w, height: h });
  await sleep(2500);
}
async function covered(p, [w, h]) {
  return p.evaluate(([w, h]) => {
    const cs = [...document.querySelectorAll('canvas')].filter((c) => c.width > 0 && getComputedStyle(c).display !== 'none' && getComputedStyle(c).visibility !== 'hidden');
    const big = cs.map((c) => ({ c, r: c.getBoundingClientRect() })).sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0];
    if (!big) return 'no canvas';
    const { r, c } = big, ar = c.width / c.height;
    if (r.width < w - 2 || r.height < h - 2) return `canvas ${Math.round(r.width)}x${Math.round(r.height)} on a ${w}x${h} screen`;
    if (Math.abs(ar - w / h) > 0.06 * (w / h)) return `canvas drawn at ${c.width}x${c.height}, wrong shape for ${w}x${h}`;
    return '';
  }, [w, h]);
}
let failed = false;
for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ['chromium']) {
  const b = await pw[engine].launch(engine === 'chromium' ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  for (const [g, [open, go]] of Object.entries(NAV)) {
    if (process.env.GAMES && !process.env.GAMES.split(',').includes(g)) continue;
    const ctx = await b.newContext({ viewport: { width: UP[0], height: UP[1] }, isMobile: engine === 'chromium', hasTouch: true, userAgent: UA });
    const p = await ctx.newPage(); const errs = [], bad = [];
    p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
    try {
      await p.goto(`${base}${g}/?dev`);
      await sleep(/shardfall|boxfire|throwdown|turbo/.test(g) ? 12000 : 5000);
      await turn(p, SIDE); let m = await covered(p, SIDE); if (m) bad.push('menu, turned sideways: ' + m);
      await p.locator(open).first().click({ timeout: 10000 }); await sleep(1200);
      await p.evaluate((go) => { const px = document.getElementById('gn-go'); const e = [...document.querySelectorAll(go)].find((x) => x.offsetParent); (px && !px.hidden ? px : e).click(); }, go);
      await sleep(4000);
      await turn(p, UP); await turn(p, SIDE); m = await covered(p, SIDE); if (m) bad.push('match, turned up and back sideways: ' + m);
      // Dec 20: Boxfire pauses while the phone is upright; turning it sideways must put you straight back in
      // the match, not leave the Paused menu up (a match started upright opened on the pause menu every time)
      if (g === 'boxfire' && await p.evaluate(() => !document.getElementById('pause').classList.contains('hidden'))) bad.push('still on the Paused menu after turning sideways');
    } catch (e) { bad.push('error: ' + e.message.split('\n')[0]); }
    if (errs.length) bad.push('page errors: ' + errs.slice(0, 2).join(' | '));
    if (bad.length) failed = true;
    console.log(`${bad.length ? '✗' : '✓'} ${engine} ${g.padEnd(12)} ${bad.length ? bad.join('; ') : 'fills the screen after turning'}`);
    await ctx.close();
  }
  await b.close();
}
server.close();
console.log(failed ? '\nROTATE CHECK FAILED' : '\nROTATE CHECK PASSED');
process.exit(failed ? 1 : 0);
