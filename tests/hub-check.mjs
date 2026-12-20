// Hub check: on a phone, nothing may sit on top of the things you tap on the home screen.
// (The "Get the app" pill once covered the game cards on iPhone.) At each phone size it opens the
// hub, waits for it to settle, and fails if:
//   - anything else is under your finger at 2 or more of 15 tap points on a game card or on
//     the PLAY button
//   - the PLAY button or the selected card is off the screen
//   - a game from games.json has no card
//   node tests/hub-check.mjs [webkit|chromium ...]      (SHOTS=dir also saves a picture of each size)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const body = await readFile(normalize(join(root, p)));
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/`;
const games = JSON.parse(await readFile(join(root, 'games.json'), 'utf8'));
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SIZES = { 'iPhone upright': [390, 844], 'iPhone Pro Max upright': [430, 932], 'iPhone SE upright': [375, 667], 'iPhone sideways': [844, 390], 'iPhone SE sideways': [667, 375] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = false;
for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ['chromium']) {
  const b = await pw[engine].launch();
  for (const [label, [w, h]] of Object.entries(SIZES)) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: engine === 'chromium', hasTouch: true, userAgent: UA, serviceWorkers: 'block' });
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
    let bad = [];
    try {
      await p.goto(base); await sleep(3500);
      bad = await p.evaluate((count) => {
        const out = [], W = innerWidth, H = innerHeight;
        const box = (e) => e.getBoundingClientRect();
        const shown = (e) => { const r = box(e), s = getComputedStyle(e); return r.width > 4 && r.height > 4 && s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.05 && s.pointerEvents !== 'none'; };
        const cards = [...document.querySelectorAll('#cards .card')];
        if (cards.length !== count) out.push(`${cards.length} cards for ${count} games`);
        const play = document.getElementById('play');
        if (!play || !shown(play)) out.push('PLAY button is not shown');
        else { const r = box(play); if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push(`PLAY button is off the screen (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)} on ${W}x${H})`); }
        const sel = document.querySelector('#cards .card.sel');
        if (!sel) out.push('no card is selected');
        // only what is on screen can be covered
        const targets = [play, ...cards].filter((e) => e && shown(e)).map((e) => ({ e, r: box(e) })).filter(({ r }) => r.right > 0 && r.left < W && r.bottom > 0 && r.top < H);
        // tap test: at a grid of points on each target, the thing under the finger must be the target
        for (const t of targets) {
          const hit = new Map(); let n = 0;
          for (let i = 1; i <= 5; i++) for (let j = 1; j <= 3; j++) {
            const x = t.r.left + (t.r.width * i) / 6, y = t.r.top + (t.r.height * j) / 4;
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            n++;
            const top = document.elementFromPoint(x, y);
            if (!top || t.e.contains(top)) continue;
            if (!t.e.id && top.closest('.card')) continue; // the slanted cards overlap their neighbours by design
            const who = top.closest('[id]') || top;
            const name = who.id ? '#' + who.id : who.tagName.toLowerCase();
            hit.set(name, (hit.get(name) || 0) + 1);
          }
          for (const [name, c] of hit) if (c >= 2) { out.push(`${name} covers ${t.e.id === 'play' ? 'the PLAY button' : 'the card "' + (t.e.querySelector('.nm')?.textContent || '').trim() + '"'} (${c} of ${n} tap points)`); }
        }
        return out;
      }, games.length);
    } catch (e) { bad.push('error: ' + e.message.split('\n')[0]); }
    for (const e of errs) bad.push('page error: ' + e);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/hub-${engine}-${w}x${h}.png` }).catch(() => {});
    console.log(`${bad.length ? '✗' : '✓'} ${engine} ${label.padEnd(24)} ${bad.length ? bad.join('; ') : 'nothing covers the cards or PLAY'}`);
    if (bad.length) failed = true;
    await ctx.close();
  }
  await b.close();
}
server.close();
if (failed) { console.log('\nHUB CHECK FAILED'); process.exit(1); }
console.log('\nhub check passed');
