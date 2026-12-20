// Error recorder check (shared/safety.js part 7 + shared/errlog.js), on phone sizes in WebKit
// (Safari's engine) and Chromium.   node tests/errlog-check.mjs [webkit|chromium ...]
//   1. every game opens with nothing recorded (a clean load must stay silent)
//   2. a script error, an unhandled promise and a missing file are each saved once, with no
//      ?query (room code) and no site address in the note
//   3. it is cheap: 2,000 repeats of one error cost under 0.05 ms each on average and at most
//      3 saves, and after 300 events the recorder switches itself off
//   4. the hub chip shows on an upright and a sideways phone, fully on screen, copies the report
//      and then clears it
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.txt': 'text/plain', '.hdr': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch (e) { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const KEY = 'bbp.errlog.v1';
const games = JSON.parse(await readFile(join(root, 'games.json'), 'utf8')).map((g) => g.path.replace(/\/$/, ''));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), KEY);
let failed = false;
const check = (ok, label, why = '') => { console.log(`${ok ? '✓' : '✗'} ${label}${ok || !why ? '' : '  ' + why}`); if (!ok) failed = true; };

for (const engine of process.argv.slice(2).length ? process.argv.slice(2) : ['webkit', 'chromium']) {
  const b = await pw[engine].launch(engine === 'chromium' ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
  const mk = (w, h) => b.newContext({ viewport: { width: w, height: h }, isMobile: engine === 'chromium', hasTouch: true, userAgent: UA, serviceWorkers: 'block', ...(engine === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });

  // 1. clean loads stay silent
  {
    const ctx = await mk(390, 844);
    for (const g of games) {
      if (process.env.GAMES && !process.env.GAMES.split(',').includes(g)) continue;
      const p = await ctx.newPage();
      await p.goto(`${base}${g}/?dev`);
      await sleep(/shardfall|boxfire|throwdown|turbo|wobble|kart/.test(g) ? 9000 : 4000);
      await sleep(1800); // a note waits 1.5 s before it is saved
      const list = await stored(p);
      check(list.length === 0, `${engine} ${g.padEnd(12)} opens with nothing recorded`, JSON.stringify(list.map((o) => o.m + (o.at ? ' at ' + o.at : ''))));
      await p.evaluate((k) => localStorage.removeItem(k), KEY);
      await p.close();
    }
    await ctx.close();
  }

  // 2 + 3. what is saved, and what it costs
  {
    const ctx = await mk(390, 844);
    const p = await ctx.newPage();
    await p.addInitScript((k) => {
      window.__saves = 0;
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, v) { if (key === k) window.__saves++; return set.call(this, key, v); };
    }, KEY);
    await p.goto(`${base}popoff/?dev&room=SECRET42`);
    await sleep(3000);
    await p.evaluate(() => {
      setTimeout(() => { throw new Error('test boom'); }, 0);
      Promise.reject(new Error('test promise'));
      const i = new Image(); i.src = 'no-such-file.png?room=SECRET42'; document.body.appendChild(i);
      const s = document.createElement('script'); s.textContent = 'setTimeout(function(){ inlineBoom(); }, 0)'; document.body.appendChild(s);
    });
    await sleep(2500);
    let list = await stored(p);
    const raw = JSON.stringify(list);
    check(list.some((o) => o.k === 'error' && /test boom/.test(o.m) && o.s), `${engine} script error saved with its stack`, raw);
    check(list.some((o) => o.k === 'promise' && /test promise/.test(o.m)), `${engine} unhandled promise saved`, raw);
    check(list.some((o) => o.k === 'load' && /no-such-file\.png/.test(o.m)), `${engine} missing file saved`, raw);
    check(list.some((o) => /inlineBoom/.test(o.m)), `${engine} inline script error saved`, raw);
    check(!/SECRET42/.test(raw) && !raw.includes('127.0.0.1'), `${engine} no ?query and no site address in the notes`, raw);
    check(list.every((o) => o.p === '/popoff/' && /^\d+x\d+$/.test(o.v) && o.t > 0), `${engine} notes carry page path, window size and time`, raw);

    const cost = await p.evaluate(async () => {
      window.__saves = 0;
      const ev = () => new ErrorEvent('error', { message: 'same again', filename: location.origin + '/popoff/src/x.js', lineno: 5, colno: 9, error: new Error('same again') });
      const evs = []; for (let i = 0; i < 250; i++) evs.push(ev());
      const t0 = performance.now();
      for (const e of evs) window.dispatchEvent(e);
      const active = (performance.now() - t0) / evs.length;
      const more = []; for (let i = 0; i < 1750; i++) more.push(ev());
      const t1 = performance.now();
      for (const e of more) window.dispatchEvent(e);
      const all = (performance.now() - t1) / more.length;
      // the same loop with no recorder, to subtract what dispatchEvent itself costs
      const quiet = new EventTarget(); const t2 = performance.now();
      for (const e of more) quiet.dispatchEvent(new Event('error'));
      return { active, all, base: (performance.now() - t2) / more.length };
    });
    await sleep(2500);
    list = await stored(p);
    const same = list.find((o) => o.m === 'same again');
    const saves = await p.evaluate(() => window.__saves);
    check(cost.active < 0.05, `${engine} a repeated error costs ${cost.active.toFixed(4)} ms each while recording (limit 0.05)`);
    check(saves <= 3, `${engine} 2,000 repeats caused ${saves} save(s) (limit 3)`);
    check(same && same.n > 200 && same.n <= 300, `${engine} repeats are counted on one note and the recorder stops at 300 events (counted ${same && same.n})`);
    check(list.length <= 6, `${engine} still only ${list.length} notes after the flood`);
    await ctx.close();
  }

  // 4. the hub chip, upright and sideways
  for (const [vn, [w, h]] of Object.entries({ 'iPhone upright': [390, 844], 'iPhone sideways': [844, 390], 'SE upright': [320, 568] })) {
    const ctx = await mk(w, h);
    const p = await ctx.newPage();
    await p.goto(base);
    await sleep(2500);
    check(await p.evaluate(() => document.getElementById('errchip').hidden), `${engine} ${vn}: no chip when nothing is saved`);
    await p.evaluate((k) => {
      localStorage.setItem(k, JSON.stringify([{ id: 'a', t: Date.now(), n: 3, p: '/crown/', v: '390x844', k: 'error', m: 'x is not defined', at: '/crown/src/main.js:10:2', s: 'ReferenceError: x is not defined\n    at go (/crown/src/main.js:10:2)' }]));
      window.dispatchEvent(new Event('gn-errlog'));
    }, KEY);
    await sleep(300);
    const st = await p.evaluate(() => {
      const c = document.getElementById('errchip'), r = c.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { text: c.textContent, on: !c.hidden && r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1 && (hit === c || c.contains(hit)), box: [r.left, r.top, r.right, r.bottom].map(Math.round).join(','), report: window.ErrLog.report() };
    });
    check(st.on && st.text === '⚠', `${engine} ${vn}: chip is on screen and tappable`, `${st.text} box ${st.box} of ${w}x${h}`);
    check(/x is not defined/.test(st.report) && /\/crown\/src\/main\.js:10:2/.test(st.report) && /3 times/.test(st.report), `${engine} ${vn}: report has the message, place and count`, st.report);
    await p.screenshot({ path: `shots/errlog-${engine}-${vn.replace(/ /g, '-')}.png` }).catch(() => {});
    await p.locator('#errchip').click();
    await sleep(400);
    const after = await p.evaluate(() => { const n = document.getElementById('errnote'), r = n.getBoundingClientRect(); return (n.hidden ? '' : n.textContent) + (r.left >= 0 && r.right <= innerWidth + 1 ? '' : ' NOTE OFF SCREEN'); });
    await p.screenshot({ path: `shots/errlog-${engine}-${vn.replace(/ /g, '-')}-copied.png` }).catch(() => {});
    if (engine === 'chromium') {
      const clip = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      check(/^Copied 1 problem\./.test(after) && !/OFF SCREEN/.test(after) && /x is not defined/.test(clip), `${engine} ${vn}: one tap copies the report`, `${after} | ${clip.slice(0, 80)}`);
    } else check(/^(Copied|Could not copy)/.test(after) && !/OFF SCREEN/.test(after), `${engine} ${vn}: tap answers (${after.slice(0, 24)})`); // headless WebKit has no clipboard permission
    if (/Copied/.test(after)) {
      await p.locator('#errchip').click();
      await sleep(200);
      check(await p.evaluate((k) => document.getElementById('errchip').hidden && !localStorage.getItem(k), KEY), `${engine} ${vn}: second tap clears the notes`);
    }
    await ctx.close();
  }
  await b.close();
}
server.close();
if (failed) { console.log('ERROR RECORDER CHECK FAILED'); process.exit(1); }
console.log('ERROR RECORDER CHECK PASSED');
