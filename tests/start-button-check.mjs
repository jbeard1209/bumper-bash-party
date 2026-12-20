// Phone check: on every game's setup screen the main Start / Fight / Play button must be on screen
// (no scrolling needed) on an iPhone upright and sideways and on a small iPhone SE, and tapping it
// must start the match. Runs in WebKit (Safari's engine) and Chromium.
//   node tests/start-button-check.mjs [webkit|chromium ...]   (serves the repo root itself)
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
const VIEWS = { 'iPhone upright': [390, 844], 'iPhone sideways': [844, 390], 'SE upright': [320, 568], 'SE sideways': [568, 320] };
// [button that opens the setup screen, the setup screen's main button]
const NAV = {
  kart: ['#b-play', '#b-go'], boxfire: ['[data-act=solo]', '[data-act=start]'], 'turbo-goal': ['[data-a=custom]', '[data-a=go]'],
  shardfall: ['#h-play', '#lb-start'], 'wobble-rush': ['[data-go=local]', '[data-go=start]'], crown: ['[data-act=cpu]', '#go'],
  longshot: ['[data-mode=party]', '#go'], tbc: ['[data-mode=test]', '[data-act=start]'], popoff: ['[data-act=play]', '[data-act=start],[data-act=go]'], throwdown: ['[data-go=setup][data-kind=cpu]', '[data-a=go]'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ['webkit', 'chromium']) {
  const b = await pw[engine].launch(engine === 'chromium' ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  for (const [vn, [w, h]] of Object.entries(VIEWS)) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: engine === 'chromium', hasTouch: true, userAgent: UA });
    for (const [g, [open, go]] of Object.entries(NAV)) {
      if (process.env.GAMES && !process.env.GAMES.split(',').includes(g)) continue; // GAMES=kart,crown checks only those
      if (process.env.GAMES && !process.env.GAMES.split(',').includes(g)) continue; // GAMES=kart,crown to check some
      const p = await ctx.newPage(); const errs = [];
      p.on('pageerror', (e) => errs.push(e.message.split('\n')[0]));
      await p.goto(`${base}${g}/?dev`);
      await sleep(/shardfall|boxfire|throwdown|turbo/.test(g) ? 12000 : 5000);
      let ok = false, msg = '';
      try {
        await p.locator(open).first().click({ timeout: 10000 });
        await sleep(1500);
        // the real button on screen, or the pinned copy (#gn-go) when the layout can't pin it
        const st = await p.evaluate((go) => {
          const on = (e) => { const r = e.getBoundingClientRect(); const x = Math.min(Math.max(r.x + r.width / 2, 1), innerWidth - 1), y = r.y + r.height / 2; const hit = document.elementFromPoint(x, y); return r.top >= -1 && r.bottom <= innerHeight + 1 && !!hit && (hit === e || e.contains(hit)); };
          const px = document.getElementById('gn-go');
          if (px && !px.hidden) return { how: 'pinned copy', on: on(px) };
          const e = [...document.querySelectorAll(go)].find((x) => x.offsetParent);
          if (!e) return { how: 'missing', on: false };
          const r = e.getBoundingClientRect(), hit = document.elementFromPoint(Math.min(Math.max(r.x + r.width / 2, 1), innerWidth - 1), r.y + r.height / 2);
          return { how: 'button', on: on(e), why: `top ${Math.round(r.top)} bottom ${Math.round(r.bottom)} of ${innerHeight}, under the middle: ${hit ? hit.tagName + (hit.id ? '#' + hit.id : '') + '.' + [...hit.classList].join('.') : 'nothing'}` };
        }, go);
        msg = st.how + (st.on ? ' on screen' : ' OFF SCREEN (' + (st.why || '') + ')');
        // nothing may cover any part of it or show through it: every point across the button is
        // the button itself, and it keeps a solid background of its own
        const clean = await p.evaluate((go) => {
          const px = document.getElementById('gn-go');
          const e = px && !px.hidden ? px : [...document.querySelectorAll(go)].find((x) => x.offsetParent);
          if (!e) return '';
          const r = e.getBoundingClientRect();
          for (const fx of [0.12, 0.5, 0.88]) for (const fy of [0.25, 0.5, 0.75]) {
            const x = r.x + r.width * fx, y = r.y + r.height * fy;
            if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
            const hit = document.elementFromPoint(x, y);
            if (hit && hit !== e && !e.contains(hit)) return `covered by ${hit.tagName.toLowerCase()}${hit.id ? '#' + hit.id : ''}.${[...hit.classList].join('.')} "${(hit.textContent || '').trim().slice(0, 20)}"`;
          }
          const cs = getComputedStyle(e);
          const a = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor); const alpha = a ? (a[1].split(',')[3] === undefined ? 1 : +a[1].split(',')[3]) : 0;
          if (e.classList.contains('gn-stick') || (alpha < 0.85 && !/gradient|url/.test(cs.backgroundImage))) return 'see-through background';
          if (+cs.opacity < 0.95 && !e.disabled) return 'faded (opacity ' + cs.opacity + ')';
          return '';
        }, go);
        if (clean) { st.on = false; msg += ' BUT ' + clean; }
        // tap where it is, without scrolling
        const sel = st.how === 'pinned copy' ? '#gn-go' : go;
        const box = await p.locator(sel).filter({ visible: true }).first().boundingBox();
        if (st.on && box) {
          await p.touchscreen.tap(Math.min(Math.max(box.x + box.width / 2, 1), w - 1), box.y + box.height / 2);
          await sleep(3000);
          const gone = await p.evaluate((go) => ![...document.querySelectorAll(go)].some((x) => x.offsetParent), go);
          msg += gone ? ', tap starts the match' : ', TAP DID NOTHING';
          ok = gone;
        }
      } catch (e) { msg += ' error: ' + e.message.split('\n')[0]; }
      if (errs.length) { ok = false; msg += ' page errors: ' + errs.slice(0, 2).join(' | '); }
      if (!ok) failed = true;
      console.log(`${ok ? '✓' : '✗'} ${engine} ${vn.padEnd(15)} ${g.padEnd(12)} ${msg}`);
      await p.close();
    }
    await ctx.close();
  }
  await b.close();
}
server.close();
console.log(failed ? '\nSTART BUTTON CHECK FAILED' : '\nSTART BUTTON CHECK PASSED');
process.exit(failed ? 1 : 0);
