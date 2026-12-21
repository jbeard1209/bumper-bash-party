// Browser check: every button on the Turbo Goal and Side Kick title menus opens what it says,
// with real touch taps at phone sizes, upright and sideways, and still does when the page moves
// under the finger between touch-down and lift-off (the phone's bars showing or hiding).
// Also plays the Ranked flow end to end: Ranked -> Play ranked match -> a match starts.
// Run: node turbo-goal/tests/menu-tap-check.mjs [webkit] [chromium]   (serves the repo itself)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pw from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.hdr': 'application/octet-stream', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

// what the page must show after each button is tapped
const TG = {
  quick: { js: `!!window.__tg && !!__tg.S && __tg.S.kind === 'local'`, name: 'a match starts' },
  surprise: { js: `!!window.__tg && !!__tg.S && __tg.S.kind === 'local'`, name: 'a match starts' },
  custom: { sel: '[data-a="start"], [data-a="go"]', not: '.ladderp', name: 'match setup' },
  side: { url: /\/turbo-goal\/side\/$/, name: 'Side Kick page' },
  online: { sel: '#screen input', not: '.ladderp', name: 'online rooms' },
  ranked: { sel: '.ladderp', name: 'Ranked' },
  stats: { not: '.ladderp, .fe-title', sel: '#screen [data-a="back"]', name: 'My stats' },
  tutorial: { js: `!!document.querySelector('.tut-card')`, name: 'tutorial' },
  help: { not: '.ladderp, .fe-title', sel: '#screen [data-a]', name: 'How to play' },
  practice: { js: `!!window.__tg && !!__tg.S && __tg.S.kind === 'local'`, name: 'free play starts' },
  training: { not: '.ladderp, .fe-title', sel: '#screen [data-a]', name: 'Training' },
  settings: { not: '.ladderp, .fe-title', sel: '#screen [data-a]', name: 'Settings' },
};
const SIZES = [[390, 664, 'upright'], [844, 390, 'sideways']];
let bad = 0, n = 0;
const note = (ok, msg) => { n++; if (!ok) bad++; console.log(`${ok ? '✓' : '✗'} ${msg}`); };

for (const bn of process.argv.slice(2).length ? process.argv.slice(2) : ['chromium']) {
  const browser = await pw[bn].launch();
  for (const [w, h, tag] of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: bn !== 'firefox', deviceScaleFactor: 2 });
    const errs = [];
    let page = null;
    // a fresh tab for every step: leaving a running 3D match is slow in WebKit on a CI machine
    const open = async (url, sel) => {
      for (let attempt = 0; ; attempt++) {
        if (page) await page.close().catch(() => {});
        page = await ctx.newPage();
        page.on('pageerror', (e) => errs.push(e.message));
        try {
          await page.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await page.waitForSelector(sel, { timeout: 60000 });
          await page.waitForTimeout(900);
          return;
        } catch (e) { if (attempt >= 1) throw e; }
      }
    };
    const centre = async (sel) => { const r = await page.locator(sel).first().boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const shows = async (want) => {
      for (let i = 0; i < 40; i++) {
        let ok = true;
        if (want.url) ok = want.url.test(new URL(page.url()).pathname);
        if (ok && want.sel) ok = (await page.locator(want.sel).count()) > 0;
        if (ok && want.not) ok = (await page.locator(want.not).count()) === 0;
        if (ok && want.js) ok = await page.evaluate(want.js).catch(() => false);
        if (ok) return true;
        await page.waitForTimeout(150);
      }
      return false;
    };
    // 1. every Turbo Goal title button, plain tap
    await open('/turbo-goal/?dev', '[data-a="side"]');
    const keys = await page.$$eval('#screen [data-a]', (els) => els.map((e) => e.dataset.a));
    note(Object.keys(TG).every((k) => keys.includes(k)), `${bn} ${tag}: Turbo Goal menu has every button (${keys.join(' ')})`);
    for (const k of keys) {
      if (!TG[k]) { note(false, `${bn} ${tag}: button "${k}" has no expectation in this check`); continue; }
      await open('/turbo-goal/?dev', `[data-a="${k}"]`);
      const [x, y] = await centre(`[data-a="${k}"]`);
      await page.touchscreen.tap(x, y);
      note(await shows(TG[k]), `${bn} ${tag}: tap "${k}" opens ${TG[k].name}`);
    }
    // 2. the page moves one row under the finger between touch-down and the click
    for (const [k, other] of [['side', 'ranked'], ['ranked', 'tutorial'], ['online', 'stats']]) {
      await open('/turbo-goal/?dev', `[data-a="${k}"]`);
      await page.evaluate(([a, b]) => {
        const A = document.querySelector(`[data-a="${a}"]`), B = document.querySelector(`[data-a="${b}"]`);
        A.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
        B.click(); // where a moved page sends the click
      }, [k, other]);
      note(await shows(TG[k]), `${bn} ${tag}: finger down on "${k}", click lands on "${other}": still opens ${TG[k].name}`);
    }
    // 3. Ranked end to end
    await open('/turbo-goal/?dev', '[data-a="ranked"]');
    await page.touchscreen.tap(...await centre('[data-a="ranked"]'));
    await page.waitForSelector('.ladderp [data-a="go"]', { timeout: 10000 });
    await page.waitForTimeout(500);
    const go = await page.locator('.ladderp [data-a="go"]').boundingBox(), back = await page.locator('.ladderp [data-a="back"]').boundingBox();
    note(go.y + go.height <= h && go.y >= 0, `${bn} ${tag}: Play ranked match is on screen`);
    note(!(back.y >= go.y + go.height - 2 && back.x < go.x + go.width / 2 + 10 && back.x + back.width > go.x + go.width / 2 - 10), `${bn} ${tag}: Back is not right under the middle of Play ranked match`);
    await page.evaluate(() => {
      const A = document.querySelector('.ladderp [data-a="go"]'), B = document.querySelector('.ladderp [data-a="back"]');
      A.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true })); B.click();
    });
    note(await shows({ js: `!!window.__tg && !!__tg.S && !!__tg.S.ranked` }), `${bn} ${tag}: finger down on Play ranked match, click lands on Back: the ranked match still starts`);
    await open('/turbo-goal/?dev', '[data-a="ranked"]');
    await page.touchscreen.tap(...await centre('[data-a="ranked"]'));
    await page.waitForSelector('.ladderp [data-a="go"]', { timeout: 10000 }); await page.waitForTimeout(500);
    await page.touchscreen.tap(...await centre('.ladderp [data-a="go"]'));
    note(await shows({ js: `!!window.__tg && !!__tg.S && !!__tg.S.ranked && !!__tg.S.game && __tg.S.game.cars.length >= 2` }), `${bn} ${tag}: Ranked -> Play ranked match starts a ranked match`);
    await page.waitForTimeout(6000);
    note(await page.evaluate(`!!__tg.S && !!__tg.S.ranked && !document.querySelector('.fe-title')`), `${bn} ${tag}: still in the ranked match 6 s later (not back on the menu)`);
    // 4. Side Kick: reached by tap, every one of its buttons, and the way back
    await open('/turbo-goal/?dev', '[data-a="side"]');
    await page.touchscreen.tap(...await centre('[data-a="side"]'));
    await page.waitForSelector('.logo.sk', { timeout: 45000 }).catch(() => {});
    note(/\/turbo-goal\/side\/$/.test(new URL(page.url()).pathname) && (await page.locator('.logo.sk').count()) > 0, `${bn} ${tag}: Side Kick button opens the Side Kick menu`);
    // from a ?dev test link the Side Kick page must be a test link too, or a locked game throws the tester out
    note(/[?&]dev\b/.test(new URL(page.url()).search), `${bn} ${tag}: the ?dev test link is carried into Side Kick`);
    await page.waitForTimeout(2500);
    note((await page.locator('#fe-lock').count()) === 0, `${bn} ${tag}: no lock screen over Side Kick on a test link`);
    // the team size picker on the Side Kick title: each choice shows on Quick Play, and 1v1 is not the default
    await open('/turbo-goal/side/?dev', '[data-a="set"][data-k="size"]');
    note(/[23]v[23]/.test(await page.locator('[data-a="quick"]').innerText()), `${bn} ${tag}: Side Kick Quick Play does not start as 1v1 (${(await page.locator('[data-a="quick"]').innerText()).replace(/\s+/g, ' ')})`);
    for (const n of [3, 1, 2]) {
      await page.touchscreen.tap(...await centre(`[data-a="set"][data-k="size"][data-v="${n}"]`));
      await page.waitForTimeout(400);
      const label = (await page.locator('[data-a="quick"]').innerText()).replace(/\s+/g, ' ');
      note(label.includes(`${n}v${n}`) && (await page.locator(`[data-a="set"][data-v="${n}"].on`).count()) === 1, `${bn} ${tag}: Side Kick team size ${n}v${n} is picked and shown on Quick Play (${label})`);
    }
    await page.touchscreen.tap(...await centre('[data-a="quick"]'));
    note(await shows({ js: `!!window.__sk && !!__sk.S && __sk.S.kind === 'local' && __sk.S.game.cars.length === 4` }), `${bn} ${tag}: Side Kick Quick Play starts the 2v2 that was picked`);
    await open('/turbo-goal/side/?dev', '[data-a="quick"]');
    const skeys = [...new Set((await page.$$eval('#screen [data-a]', (els) => els.map((e) => e.dataset.a))).filter((k) => k !== 'set'))];
    for (const k of skeys) {
      await open('/turbo-goal/side/?dev', `[data-a="${k}"]`);
      const at = await page.locator(`[data-a="${k}"]`).first().boundingBox({ timeout: 5000 }).catch(() => null);
      if (!at) {
        const now = await page.evaluate(() => ({ btns: [...document.querySelectorAll('#screen [data-a]')].map((e) => e.dataset.a).join(' '), cls: document.querySelector('#screen').className, body: document.body.className }));
        note(false, `${bn} ${tag}: Side Kick button "${k}" vanished from the title before the tap (screen now: ${JSON.stringify(now)})`);
        continue;
      }
      await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
      await page.waitForTimeout(1200);
      const st = await page.evaluate(() => ({ title: !!document.querySelector('.logo.sk'), path: location.pathname }));
      note(!st.title && /\/side\/$/.test(st.path), `${bn} ${tag}: Side Kick tap "${k}" leaves the title for its own screen`);
    }
    await open('/turbo-goal/side/?dev', '[data-a="quick"]');
    if (await page.locator('.foot a').isVisible()) { // hidden on short screens, where the Home button is the way out
      await page.touchscreen.tap(...await centre('.foot a'));
      await page.waitForSelector('[data-a="side"]', { timeout: 45000 }).catch(() => {});
      note(/\/turbo-goal\/$/.test(new URL(page.url()).pathname), `${bn} ${tag}: Side Kick's "Turbo Goal (3D)" link goes back to Turbo Goal`);
    }
    note(errs.length === 0, `${bn} ${tag}: no script errors${errs.length ? ' (' + errs[0] + ')' : ''}`);
    await ctx.close();
  }
  await browser.close();
}
server.close();
console.log(bad ? `\nMENU TAP CHECK FAILED: ${bad} of ${n}` : `\nMENU TAP CHECK PASSED: ${n} checks`);
process.exit(bad ? 1 : 0);
